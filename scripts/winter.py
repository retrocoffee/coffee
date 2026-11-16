"""Attach the approved winter effect only when enabled by the administrator."""
import re

STYLESHEET = '<link rel="stylesheet" href="./winter.css?v=20261116">'
SCRIPT = '<script src="./winter-snow.js?v=20261116" defer></script>'
BUTTON = '<button class="snow-logo-button" type="button" aria-label="Стряхнуть снег с логотипа и названия" title="Нажмите, чтобы стряхнуть снег">'
MARK = r'<picture\b[^>]*\bclass="brand-mark"[^>]*>[\s\S]*?</picture>'


def apply(html, enabled):
    """Repeatable on/off builds preserve the original logo, menu and other scripts."""
    html = re.sub(r'\n?<link\b[^>]*\bhref="\./winter\.css(?:\?[^"\s]*)?"[^>]*>', '', html)
    html = re.sub(r'\n?<script\b[^>]*\bsrc="\./winter-snow\.js(?:\?[^"\s]*)?"[^>]*>\s*</script>', '', html)
    html = re.sub(r'<button\b[^>]*\bclass="snow-logo-button"[^>]*>\s*(' + MARK + r')\s*</button>', r'\1', html)
    if not enabled:
        return html
    html, count = re.subn(MARK, lambda match: BUTTON + '\n' + match[0] + '\n</button>', html)
    if count != 1:
        raise ValueError('Для зимнего оформления нужен один логотип brand-mark.')
    if html.count('</head>') != 1 or html.count('</body>') != 1:
        raise ValueError('Не найдены head/body страницы для зимнего оформления.')
    html = html.replace('</head>', STYLESHEET + '\n</head>')
    return html.replace('</body>', SCRIPT + '\n</body>')
