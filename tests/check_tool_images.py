"""Check generated tool card images: python tests/check_tool_images.py BUILD_DIR."""
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urljoin, urlparse
import sys
import unittest

from check_science_preview import source_records

BUILD = Path(sys.argv.pop(1))
SOURCE = Path(__file__).resolve().parents[1]


class ToolImages(HTMLParser):
    def __init__(self, html):
        super().__init__()
        self.images = []
        self.href = None
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'a':
            self.href = attrs.get('href')
        if tag == 'img' and 'card-image' in attrs.get('class', '').split():
            self.images.append((self.href, attrs))

    def handle_endtag(self, tag):
        if tag == 'a':
            self.href = None


class RenderedToolImages(unittest.TestCase):
    def test_every_tool_has_a_published_preview(self):
        images = ToolImages((BUILD / 'tools/index.html').read_text(encoding='utf-8')).images
        tools = [f'/tools/{key}/' for key, _, draft in source_records(SOURCE / 'content/tool-db', 'index.md') if not draft]
        self.assertGreater(len(tools), 0)
        self.assertCountEqual([href for href, _ in images], tools)
        self.assertEqual(len({image['alt'] for _, image in images}), len(tools))
        for _, image in images:
            with self.subTest(src=image.get('src')):
                self.assertTrue(image['alt'].strip(), 'Tool cover needs alternative text')
                path = urlparse(urljoin('/tools/', image['src'])).path
                self.assertTrue(path, 'Image URL must have a real file path')
                self.assertNotIn('ZgotmplZ', image['src'])
                resource = BUILD / unquote(path).lstrip('/')
                self.assertTrue(resource.is_file(), str(resource))
                data = resource.read_bytes()
                self.assertEqual(data[:4], b'RIFF')
                self.assertEqual(data[8:12], b'WEBP')
                self.assertGreater(int(image['width']), 0)
                self.assertGreater(int(image['height']), 0)


if __name__ == '__main__':
    unittest.main()
