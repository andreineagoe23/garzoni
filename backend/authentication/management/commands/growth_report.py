import json
from datetime import date

from django.core.management.base import BaseCommand

from authentication.services.growth_report import (
    GATE_MIN_NEW_USERS,
    GATE_PUSH_OPT_IN,
    GATE_LESSON_1_READ,
    GATE_RETURN_D3,
    READ_SECONDS_PER_SECTION,
    build_growth_report,
)


def _fmt_pct(value):
    return "n/a" if value is None else f"{value}%"


def _fmt_rate(rate):
    return f"{rate['returned']}/{rate['users']} ({_fmt_pct(rate['pct'])})"


def _fmt_gate(value):
    return {True: "PASS", False: "not yet", None: "no data yet"}[value]


class Command(BaseCommand):
    help = (
        "Weekly growth table: signups, actives, first session, return rates, push opt-in, "
        "bulk completions. Excludes staff and Play test robots. Run every Monday."
    )

    def add_arguments(self, parser):
        parser.add_argument("--weeks", type=int, default=6, help="Weeks to show (default 6)")
        parser.add_argument("--as-of", type=date.fromisoformat, help="YYYY-MM-DD, default today")
        parser.add_argument("--json", action="store_true", help="Print raw JSON")

    def handle(self, *args, **options):
        report = build_growth_report(weeks=max(1, options["weeks"]), as_of=options["as_of"])
        if options["json"]:
            self.stdout.write(json.dumps(report, indent=2))
            return

        w = self.stdout.write
        w(f"Growth report as of {report['as_of']} (UTC weeks from {report['window_start']})\n")
        header = (
            f"{'week':<11} {'signups':>7} {'ios/and/web/?':>14} {'active':>6} {'return':>6} "
            f"{'lessons':>7} {'bulk':>5} {'push shown/yes':>14}"
        )
        w(header)
        w("-" * len(header))
        for r in report["weeks"]:
            split = (
                f"{r['signups_ios']}/{r['signups_android']}/{r['signups_web']}"
                f"/{r['signups_unknown']}"
            )
            push = f"{r['push_prompts_shown']}/{r['push_prompts_accepted']}"
            mark = "*" if r["partial"] else " "
            w(
                f"{r['week_start']}{mark} {r['signups']:>7} {split:>14} {r['active_users']:>6} "
                f"{r['returning_active_users']:>6} {r['lessons_completed']:>7} "
                f"{r['bulk_completions']:>5} {push:>14}"
            )
        w("* week still running. return = active this week and joined before it.\n")

        t, c, g = report["totals"], report["cohort"], report["gate"]
        paying = ", ".join(f"{k} {v}" for k, v in t["paying"].items()) or "0"
        w(f"Users, all time      {t['users_all_time']}")
        w(f"Paying               {paying}")
        w(f"With timezone        {t['with_timezone']}")
        w(f"With push token      {t['with_push_token']}\n")

        w(f"Cohort: {c['new_users']} signups in the window, {c['with_activity']} with activity")
        w(
            f"  first session        median {c['first_session_median_min']} min, "
            f"p75 {c['first_session_p75_min']} min"
        )
        w(f"  came back day 1-3    {_fmt_rate(c['returned_day_1_3'])}")
        w(f"  ever came back       {_fmt_rate(c['returned_ever'])}")
        w(f"  active day 7+        {_fmt_rate(c['active_day_7_plus'])}")
        w(f"  active day 28+       {_fmt_rate(c['active_day_28_plus'])}")
        w(
            f"  push opt-in          {c['finishers_with_push_token']}/{c['lesson_finishers']} "
            f"lesson finishers ({_fmt_pct(c['push_opt_in_pct'])})"
        )
        r1 = c["lesson_1_read"]
        w(
            f"  lesson 1 read        {r1['read']}/{r1['users']} ({_fmt_pct(r1['pct'])}), median "
            f"{c['lesson_1_median_section_seconds']} s per section "
            f"(read = >= {READ_SECONDS_PER_SECTION} s)"
        )
        prompts = ", ".join(f"{k} {v}" for k, v in c["push_prompts_by_source"].items()) or "none"
        w(f"  push prompts         {prompts}\n")

        w("Phase 4 gate (read on at least 40 new users)")
        w(f"  new users >= {GATE_MIN_NEW_USERS}        {_fmt_gate(g['enough_new_users'])}")
        w(f"  back day 1-3 >= {GATE_RETURN_D3:g}%    {_fmt_gate(g['return_d1_3_ok'])}")
        w(f"  push opt-in >= {GATE_PUSH_OPT_IN:g}%     {_fmt_gate(g['push_opt_in_ok'])}")
        w(f"  lesson 1 read >= {GATE_LESSON_1_READ:g}%  {_fmt_gate(g['lesson_1_read_ok'])}")
