"""Text the API sends must follow the app language, and never lose its machine codes."""

import ast
from datetime import date
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from django.conf import settings
from django.contrib.auth.models import User
from django.core.cache import cache
from django.test import SimpleTestCase, TestCase
from rest_framework.test import APIClient

from budgeting.services import copy_ro, dashboard, statement_analysis
from budgeting.services.categorization import CATEGORY_LABELS
from budgeting.services.statements import ParsedRow
from core.messages_ro import MESSAGES, ro_count, to_romanian
from core.renderers import localize_payload
from finance.services.next_steps import _COPY_RO, build_next_steps

RO = {"HTTP_X_APP_LANGUAGE": "ro"}
# Sent by Django, DRF or SimpleJWT, or built from a variable, so not literals in our code.
_NOT_IN_SOURCE = {
    "Authentication credentials were not provided.",
    "Incorrect authentication credentials.",
    "Given token not valid for any token type",
    "Token is invalid or expired",
    "Token is invalid",
    "Token is expired",
    "User is inactive",
    "You do not have permission to perform this action.",
    "Not found.",
    "A server error occurred.",
    "Invalid input.",
    "This field is required.",
    "This field may not be blank.",
    "This field may not be null.",
    "Enter a valid email address.",
    "A valid number is required.",
    "A valid integer is required.",
    "Not a valid string.",
    "Must be a valid boolean.",
    "This password is too common.",
    "This password is entirely numeric.",
    "A user with that username already exists.",
    "No streak_freeze items available.",
    "No streak_boost items available.",
    "streak_freeze used successfully.",
    "streak_boost used successfully.",
}


class MessageTableTest(SimpleTestCase):
    def test_every_key_is_still_sent_by_the_code(self):
        """An edited English message silently falls back to English; catch it here."""
        found = set()
        for path in Path(settings.BASE_DIR).rglob("*.py"):
            parts = set(path.parts)
            if parts & {".venv", "migrations", "tests"} or path.name == "messages_ro.py":
                continue
            for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
                if isinstance(node, ast.Constant) and isinstance(node.value, str):
                    found.add(node.value)
        self.assertEqual(set(MESSAGES) - _NOT_IN_SOURCE - found, set())

    def test_messages_with_a_value(self):
        cases = {
            "Request was throttled. Expected available in 45 seconds.": "45 de secunde",
            "Request was throttled. Expected available in 3 seconds.": "3 secunde",
            "Request was throttled. Expected available in 61 seconds.": "2 minute",
            "Request was throttled. Expected available in 86000 seconds.": "24 de ore",
            "You must confirm you are at least 16 years old.": "16 ani",
            "2 row(s) were skipped because they had no usable date or amount.": "2 rânduri",
        }
        for english, expected in cases.items():
            self.assertIn(expected, to_romanian(english))

    def test_joined_password_rules(self):
        text = (
            "This password is too short. It must contain at least 8 characters. "
            "This password is too common. This password is entirely numeric."
        )
        self.assertEqual(
            to_romanian(text),
            "Parola este prea scurtă. Trebuie să aibă cel puțin 8 caractere. "
            "Parola este prea comună. Parola nu poate conține doar cifre.",
        )

    def test_unknown_text_is_untouched_and_never_half_translated(self):
        for text in ("Something new.", "An error occurred. Something new.", "", "file_too_large"):
            self.assertEqual(to_romanian(text), text)

    def test_plural_forms(self):
        forms = ("zi", "zile", "de zile")
        self.assertEqual(
            [ro_count(n, *forms) for n in (0, 1, 2, 19, 20, 101, 120)],
            ["0 zile", "1 zi", "2 zile", "19 zile", "20 de zile", "101 zile", "120 de zile"],
        )


class PayloadTest(SimpleTestCase):
    def test_codes_survive_and_input_is_not_mutated(self):
        body = {
            "error": "Invalid action.",
            "code": "Invalid action.",
            "errors": {"x": ["Not found."]},
        }
        out = localize_payload(body, "ro", is_error=True)
        self.assertEqual(out["error"], "Acțiune invalidă.")
        self.assertEqual(out["code"], "Invalid action.")
        self.assertEqual(out["errors"]["x"], ["Nu am găsit ce căutai."])
        self.assertEqual(body["error"], "Invalid action.")

    def test_success_bodies_only_change_message_keys(self):
        body = {"message": "Lesson completed!", "title": "Lesson completed!"}
        out = localize_payload(body, "ro", is_error=False)
        self.assertEqual(out, {"message": "Lecție terminată!", "title": "Lesson completed!"})
        self.assertIs(localize_payload(body, "en", is_error=False), body)


class ApiLanguageTest(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()

    def test_unauthenticated_error(self):
        english = self.client.get("/api/economic-calendar/")
        romanian = self.client.get("/api/economic-calendar/", **RO)
        self.assertEqual(english.json()["detail"], "Authentication credentials were not provided.")
        self.assertEqual(romanian.json()["detail"], "Trebuie să te conectezi.")
        self.assertEqual(romanian.status_code, english.status_code)

    def test_retired_calendar_never_returns_events(self):
        self.client.force_authenticate(User.objects.create_user("calendar_user"))
        response = self.client.get("/api/economic-calendar/", **RO)
        self.assertEqual(response.status_code, 410)
        self.assertEqual(
            response.json(),
            {
                "error": "Actualizează aplicația ca să vezi calendarul economic.",
                "code": "calendar_retired",
            },
        )

    def test_next_steps(self):
        self.client.force_authenticate(User.objects.create_user("ro_user"))
        steps = self.client.get("/api/next-steps/", **RO).json()["steps"]
        self.assertEqual(
            [s["title"] for s in steps],
            [_COPY_RO["setup-envelope"][0], _COPY_RO["setup-goal"][0]],
        )

    def test_next_step_ids_do_not_depend_on_language(self):
        user = User.objects.create_user("ids_user")
        ids = [[s["id"] for s in build_next_steps(user, lang)["steps"]] for lang in ("en", "ro")]
        self.assertEqual(*ids)


def _ctx(**overrides):
    values = dict(
        net_worth=Decimal("12500"),
        savings_rate=12.0,
        risk_score=30,
        goal_count=3,
        on_track_goals=1,
        real_holdings_count=2,
        monthly_contribution=Decimal("1500"),
        currency="RON",
        net_worth_currency="USD",
    )
    return dashboard.DashboardContext(**{**values, **overrides})


class CfoNarrativeTest(TestCase):
    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user("cfo_user")

    def test_fallback_text(self):
        text = dashboard._build_narrative(_ctx(), language="ro")
        self.assertIn("12.500 USD", text)
        self.assertIn("2 poziții reale", text)
        self.assertIn("1 din 3", text)
        self.assertNotIn("Your", text)
        self.assertIn("12,500 USD", dashboard._build_narrative(_ctx()))

    def test_ai_text_is_cached_per_language(self):
        ctx = _ctx()
        key = dashboard.narrative_cache_key(self.user.id, dashboard.context_hash(ctx), "en")
        cache.set(key, "English summary", 60)
        with (
            self.settings(OPENAI_API_KEY="test"),
            patch.object(dashboard, "get_user_plan", return_value="plus"),
        ):
            english = dashboard.resolve_narrative(self.user, ctx, enqueue=False)
            romanian = dashboard.resolve_narrative(self.user, ctx, enqueue=False, language="ro")
        self.assertEqual(english["text"], "English summary")
        self.assertEqual(romanian["status"], "pending")
        self.assertIn("Averea ta netă", romanian["text"])

    def test_prompt_asks_for_romanian(self):
        reply = SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content="Salut"))])
        with self.settings(OPENAI_API_KEY="test"), patch("openai.OpenAI") as client:
            create = client.return_value.chat.completions.create
            create.return_value = reply
            dashboard.generate_ai_narrative(self.user, _ctx(), "ro")
            self.assertIn("Romanian", create.call_args.kwargs["messages"][0]["content"])
            dashboard.generate_ai_narrative(self.user, _ctx())
            self.assertNotIn("Romanian", create.call_args.kwargs["messages"][0]["content"])


class StatementCopyTest(SimpleTestCase):
    def _analysis(self, income="3000"):
        def row(day, value, text):
            return ParsedRow(
                posted_at=date(2026, 11, day),
                amount=Decimal(value),
                currency="RON",
                description=text,
                raw_category="",
            )

        rows = [row(1, income, "SALARY ACME")] if income else [row(1, "10", "SALARY ACME")]
        rows += [
            row(2, "-55.99", "NETFLIX.COM"),
            row(28, "-55.99", "NETFLIX.COM"),
            row(7, "-900", "LIDL"),
            row(8, "-200", "BET365"),
            row(15, "-100", "UBER TRIP"),
        ]
        return statement_analysis.analyze(rows, currency="RON")

    def test_every_insight_is_translated(self):
        kinds = set()
        for income in ("3000", ""):
            english = self._analysis(income)
            romanian = copy_ro.localize_analysis(english, "ro")
            for before, after in zip(english["insights"], romanian["insights"]):
                kinds.add(before["kind"])
                self.assertEqual((before["kind"], before["tone"]), (after["kind"], after["tone"]))
                self.assertNotEqual(before["title"], after["title"], before["kind"])
                self.assertNotEqual(before["detail"], after["detail"], before["kind"])
            self.assertEqual(english["totals"], romanian["totals"])
            self.assertIs(copy_ro.localize_analysis(english, "en"), english)
        self.assertLessEqual(
            {"savings_rate", "overspend", "top_category", "recurring", "run_rate"}, kinds
        )
        self.assertLessEqual(
            {"large_transaction", "essentials_split", "no_spend_days", "gambling"}, kinds
        )

    def test_category_names(self):
        self.assertEqual(set(copy_ro._CATEGORY_LABELS_RO), set(CATEGORY_LABELS))
        self.assertEqual(copy_ro.category_label("groceries", "Groceries", "ro"), "Alimente")
        self.assertEqual(copy_ro.category_label("groceries", "Mega Image", "ro"), "Mega Image")
        self.assertEqual(copy_ro.category_label("groceries", "Groceries", "en"), "Groceries")
        self.assertEqual(copy_ro.amount(1234.5), "1.234,50")
