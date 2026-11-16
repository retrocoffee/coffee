"""Winter settings must survive builds and remain restricted to cafe administrators."""
import copy
import os
import re
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from bot import season
from bot.telegram_bot import Bot, fingerprint
from scripts.winter import apply
from support import sample_menu


class WinterBuildTests(unittest.TestCase):
    def test_legacy_default_and_winter_do_not_share_halloween_expiry(self):
        for config, expected in [({'halloween': False}, True),
                                 ({'halloween': False, 'winter': True, 'until': '2020-01-01'}, True),
                                 ({'halloween': True, 'winter': False}, False)]:
            with self.subTest(config=config), patch('bot.season.load', return_value=config):
                self.assertEqual(season.winter_enabled(), expected)
        for value in ('false', 0, 1, None, [], {}):
            with self.subTest(value=value), self.assertRaises(ValueError):
                season.validate({'halloween': False, 'winter': value})

    def test_enable_disable_enable_preserves_menu_profile_and_logo(self):
        original = Path('public/index.html').read_text()
        disabled = apply(original, False)
        self.assertNotIn('./winter.css', disabled)
        self.assertNotIn('./winter-snow.js', disabled)
        self.assertNotIn('snow-logo-button', disabled)
        for pattern in (r'<main\b[\s\S]*?</main>',
                        r'<!-- carousel:start -->[\s\S]*?<!-- carousel:end -->',
                        r'<!-- site-info:start -->[\s\S]*?<!-- site-info:end -->',
                        r'<picture class="brand-mark">[\s\S]*?</picture>'):
            self.assertEqual(re.search(pattern, original)[0], re.search(pattern, disabled)[0])
        enabled = apply(disabled, True)
        self.assertEqual(enabled, apply(enabled, True))
        self.assertEqual(enabled.count('href="./winter.css?'), 1)
        self.assertEqual(enabled.count('src="./winter-snow.js?'), 1)
        self.assertEqual(enabled.count('class="snow-logo-button"'), 1)
        self.assertEqual(apply(enabled, False), disabled)
        self.assertNotIn("script-src 'unsafe-inline'", enabled)
        self.assertEqual('src="./analytics.js' in enabled, 'src="./analytics.js' in original)

    def test_enabled_design_cannot_silently_publish_without_its_logo(self):
        with self.assertRaises(ValueError):
            apply('<html><head></head><body></body></html>', True)


class WinterBotTests(unittest.TestCase):
    def setUp(self):
        with patch.dict(os.environ, TELEGRAM_BOT_TOKEN='test', TELEGRAM_ADMIN_IDS='123,456'):
            self.bot = Bot()
        self.bot.generation_pool.shutdown()
        self.bot.send = Mock()
        self.bot.api = Mock(return_value={'message_id': 42})
        self.bot.ensure_reply_keyboard = Mock()
        for uid in (123, 456):
            menu = sample_menu()
            self.bot.sessions[uid] = {'menu': menu, 'base': fingerprint(menu)}
        self.config = {'halloween': True, 'until': '2026-10-31', 'winter': True}
        self.enterContext(patch('bot.telegram_bot.git', return_value=''))
        self.enterContext(patch('bot.season.load', side_effect=lambda: copy.deepcopy(self.config)))

    def open(self, uid=123):
        self.bot.action(uid, ('winter',), 1)

    def test_home_has_a_dedicated_winter_section(self):
        with patch('bot.telegram_bot.load', side_effect=sample_menu):
            self.bot.home(123)
        buttons = self.bot.send.call_args.args[2]
        self.assertIn(('❄️ Зимний дизайн', ('winter',)), buttons)

    def test_open_refreshes_status_and_cancels_pending_text_input(self):
        self.bot.sessions[123]['input'] = ('prices', ())
        self.config['winter'] = False
        self.open()
        self.assertNotIn('input', self.bot.sessions[123])
        _, text, buttons = self.bot.send.call_args.args
        self.assertIn('Сохранённое состояние: выключен', text)
        self.assertIn(('✅ Включить зимний дизайн', ('winter-set', True)), buttons)

    def test_both_switch_directions_save_only_design_and_dispatch(self):
        self.open()
        original_menu = copy.deepcopy(self.bot.sessions[123]['menu'])
        with patch('bot.season.publish', return_value=True) as publish, patch('bot.telegram_bot.dispatch') as dispatch:
            self.bot.action(123, ('winter-set', False), 2)
            saved, baseline, update_id, _ = publish.call_args.args
            self.assertEqual(saved, dict(self.config, winter=False))
            self.assertEqual(baseline, self.config)
            self.assertEqual(update_id, 2)
            dispatch.assert_called_once()
            self.bot.action(123, ('winter-set', True), 3)
            saved, baseline, _, _ = publish.call_args.args
            self.assertEqual(saved, self.config)
            self.assertFalse(baseline['winter'])
            self.assertEqual(dispatch.call_count, 2)
        self.assertEqual(self.bot.sessions[123]['menu'], original_menu)
        self.assertTrue(self.config['winter'])

    def test_same_state_does_not_create_another_deployment(self):
        self.open()
        with patch('bot.season.publish', return_value=False), patch('bot.telegram_bot.dispatch') as dispatch:
            self.bot.action(123, ('winter-set', True), 2)
            dispatch.assert_not_called()
        self.assertIn('Это состояние уже сохранено', self.bot.send.call_args.args[1])

    def test_failed_deployment_keeps_saved_state_and_offers_retry(self):
        self.open()
        with patch('bot.season.publish', return_value=True), patch('bot.telegram_bot.dispatch', side_effect=RuntimeError):
            self.bot.action(123, ('winter-set', False), 2)
        self.assertFalse(self.bot.sessions[123]['winter_base']['winter'])
        _, text, buttons = self.bot.send.call_args.args
        self.assertIn('Настройка сохранена, но публикация не запустилась', text)
        self.assertIn(('↻ Опубликовать повторно', ('deploy',)), buttons)

    def test_stale_admin_cannot_overwrite_another_edit(self):
        self.open()
        with patch('bot.season.publish', side_effect=ValueError('Оформление уже изменилось.')), \
             patch('bot.telegram_bot.dispatch') as dispatch:
            with self.assertRaises(ValueError):
                self.bot.action(123, ('winter-set', False), 2)
            dispatch.assert_not_called()
        self.assertTrue(self.bot.sessions[123]['winter_base']['winter'])

    def test_missing_screen_or_invalid_state_never_writes(self):
        with patch('bot.season.publish') as publish:
            with self.assertRaises(ValueError):
                self.bot.action(123, ('winter-set', False), 2)
            for value in (0, 'false', None):
                with self.subTest(value=value), self.assertRaises(ValueError):
                    self.bot.winter_set(123, value, 2)
            publish.assert_not_called()

    def test_only_private_admin_with_their_own_callback_can_switch(self):
        self.open()
        self.bot.callbacks['winter-button'] = (123, ('winter-set', False))
        with patch('bot.season.publish') as publish:
            for uid, chat, kind in ((999, 999, 'private'), (123, 123, 'group'), (456, 456, 'private'), (123, 456, 'private')):
                self.bot.handle({'update_id': 2, 'callback_query': {'id': 'callback',
                    'from': {'id': uid}, 'data': 'winter-button',
                    'message': {'message_id': 42, 'chat': {'id': chat, 'type': kind}}}})
            publish.assert_not_called()
