from pathlib import Path

from django.conf import settings
from django.template.loader import get_template
from django.test import SimpleTestCase

TEMPLATES = Path(settings.BASE_DIR) / "core" / "templates"


class TemplateSyntaxTests(SimpleTestCase):
    """Formatters like to wrap `{% ... %}` across lines, which Django then prints as text."""

    def test_every_template_compiles(self):
        paths = sorted((TEMPLATES / "emails").glob("*.html"))
        self.assertTrue(paths)
        for path in paths:
            name = str(path.relative_to(TEMPLATES))
            with self.subTest(template=name):
                get_template(name)

    def test_no_tag_is_split_across_lines(self):
        for path in sorted(TEMPLATES.rglob("*.html")):
            for number, line in enumerate(path.read_text().splitlines(), 1):
                with self.subTest(template=path.name, line=number):
                    self.assertEqual(line.count("{%"), line.count("%}"))
                    self.assertEqual(line.count("{{"), line.count("}}"))
