"""Romanian text for the money tools: category names, statement insights, CFO summary.

The services compute in English; views call ``localize_*`` on the finished payload, so the
numbers come from one place whatever the language.
"""

from __future__ import annotations

from typing import Dict, List, Sequence

from budgeting.services.categorization import CATEGORY_LABELS
from core.messages_ro import ro_count

_CATEGORY_LABELS_RO = {
    "groceries": "Alimente",
    "eating_out": "Mâncat în oraș",
    "transport": "Transport",
    "fuel": "Combustibil",
    "housing": "Locuință",
    "utilities": "Utilități",
    "phone_internet": "Telefon și internet",
    "shopping": "Cumpărături",
    "entertainment": "Divertisment",
    "subscriptions": "Abonamente",
    "health": "Sănătate",
    "education": "Educație",
    "travel": "Călătorii",
    "insurance": "Asigurări",
    "fees_interest": "Comisioane și dobânzi",
    "savings": "Economii și investiții",
    "cash": "Retrageri de numerar",
    "transfers": "Transferuri",
    "gambling": "Jocuri de noroc",
    "income": "Venituri",
    "other": "Altele",
}


def category_label(slug: str, label: str, language: str) -> str:
    """Translate a built-in category name; a name the user typed is left alone."""
    if language != "ro" or slug not in _CATEGORY_LABELS_RO:
        return label
    built_in = {CATEGORY_LABELS[slug].lower(), slug.replace("_", " ").lower()}
    return _CATEGORY_LABELS_RO[slug] if (label or "").lower() in built_in else label


def amount(value, decimals: int = 2) -> str:
    """``1.234,50`` — Romanian separators."""
    text = f"{float(value):,.{decimals}f}"
    return text.replace(",", " ").replace(".", ",").replace(" ", ".")


def _localize_rows(rows: Sequence[Dict]) -> List[Dict]:
    out = []
    for row in rows or []:
        row = dict(row)
        for key in ("label", "category_label"):
            if key in row:
                row[key] = category_label(row.get("category", ""), row[key], "ro")
        out.append(row)
    return out


def localize_sample(rows: Sequence[Dict], language: str) -> List[Dict]:
    return _localize_rows(rows) if language == "ro" else list(rows)


def localize_analysis(analysis: Dict, language: str) -> Dict:
    """Copy of a ``statement_analysis.analyze`` payload with Romanian text."""
    if language != "ro" or not analysis:
        return analysis
    out = dict(analysis)
    for key in ("categories", "top_merchants", "largest_transactions", "recurring"):
        out[key] = _localize_rows(analysis.get(key))
    out["insights"] = [
        {**insight, **(_insight(insight["kind"], out) or {})}
        for insight in analysis.get("insights", [])
    ]
    return out


def _insight(kind: str, a: Dict) -> Dict | None:
    cur = a.get("currency") or ""

    def money(value) -> str:
        return f"{amount(value)} {cur}".strip()

    totals = a["totals"]
    if kind == "savings_rate":
        rate = totals["net"] / totals["income"] * 100
        return {
            "title": f"Ai păstrat {money(totals['net'])} din {money(totals['income'])} încasați",
            "detail": f"Înseamnă o rată de economisire de {rate:.0f}% în această perioadă.",
        }
    if kind == "overspend":
        return {
            "title": f"Ai cheltuit cu {money(-totals['net'])} mai mult decât ai câștigat",
            "detail": "În această perioadă, cheltuielile au depășit veniturile.",
        }
    if kind == "top_category":
        top = next(c for c in a["categories"] if c["category"] not in ("transfers", "savings"))
        return {
            "title": f"Cea mai mare cheltuială: {top['label']}, {money(top['spent'])}",
            "detail": f"Reprezintă {top['share']:.0f}% din tot ce ai cheltuit.",
        }
    if kind == "recurring":
        monthly = sum(row["typical_amount"] for row in a["recurring"])
        payments = ro_count(
            len(a["recurring"]), "plată recurentă", "plăți recurente", "de plăți recurente"
        )
        return {
            "title": f"{payments}, în total circa {money(monthly)}",
            "detail": "Abonamentele și costurile fixe sunt cel mai ușor de redus.",
        }
    if kind == "run_rate":
        daily = totals["spent"] / a["days_covered"]
        return {
            "title": f"Aproximativ {money(daily)} pe zi",
            "detail": f"În ritmul acesta, o lună întreagă costă cam {money(daily * 30)}.",
        }
    if kind == "large_transaction":
        biggest = a["largest_transactions"][0]
        year, month, day = biggest["date"].split("-")
        return {
            "title": f"O singură plată a fost de {money(biggest['amount'])}",
            "detail": (
                f"{biggest['merchant']}, pe {day}.{month}.{year}, înseamnă peste o cincime din "
                "tot ce ai cheltuit."
            ),
        }
    if kind == "essentials_split":
        split = a["essentials"]
        return {
            "title": f"{split['discretionary_share']:.0f}% din cheltuieli au fost opționale",
            "detail": (
                f"{money(split['essential'])} pe lucruri esențiale și "
                f"{money(split['discretionary'])} pe restul. A doua sumă este cea pe care chiar "
                "o poți schimba."
            ),
        }
    if kind == "weekend_heavy":
        return {
            "title": f"{a['rhythm']['weekend_share']:.0f}% din cheltuieli au fost în weekend",
            "detail": (
                "Weekendul înseamnă două zile din șapte, deci peste circa 29% arată că acolo "
                "se duc banii."
            ),
        }
    if kind == "no_spend_days":
        days = ro_count(a["rhythm"]["no_spend_days"], "zi", "zile", "de zile")
        return {
            "title": f"{days} fără nicio cheltuială",
            "detail": "Zilele fără cheltuieli sunt cel mai ieftin obicei pe care îl poți crește.",
        }
    if kind == "gambling":
        spent = next(c["spent"] for c in a["categories"] if c["category"] == "gambling")
        return {
            "title": f"{money(spent)} s-au dus pe jocuri de noroc",
            "detail": "Merită verificat, dacă nu a fost intenționat.",
        }
    return None


def cfo_narrative(ctx) -> str:
    """Romanian twin of ``dashboard._build_narrative``."""
    pieces: List[str] = []
    if ctx.net_worth > 0:
        holdings = ro_count(
            ctx.real_holdings_count, "poziție reală", "poziții reale", "de poziții reale"
        )
        pieces.append(
            f"Averea ta netă urmărită este de {amount(ctx.net_worth, 0)} "
            f"{ctx.net_worth_currency}, din {holdings}."
        )
    else:
        pieces.append(
            "Încă nu vedem nicio poziție reală. Adaugă ce deții deja din Exploratorul de piețe "
            "ca să deblochezi proiecțiile."
        )
    if ctx.savings_rate is not None:
        if ctx.savings_rate >= 20:
            pieces.append(
                f"Rata ta de economisire de {ctx.savings_rate:.0f}% este excelentă: pui deoparte "
                "mai mult decât majoritatea."
            )
        elif ctx.savings_rate > 0:
            pieces.append(
                f"Economisești cam {ctx.savings_rate:.0f}% din venit luna aceasta. Dacă te "
                "apropii de 20%, îți atingi obiectivele mult mai repede."
            )
        else:
            pieces.append(
                "Luna aceasta cheltuielile depășesc veniturile. Uită-te la categoriile cele mai "
                "mari în Planificatorul de buget înainte să îți pui obiective noi."
            )
    if ctx.goal_count:
        pieces.append(
            f"Obiective în grafic: {ctx.on_track_goals} din {ctx.goal_count}, la ritmul actual de "
            f"{amount(ctx.monthly_contribution, 0)} {ctx.currency} pe lună."
        )
    if ctx.real_holdings_count > 0:
        score = f"Scorul tău de diversificare este {ctx.risk_score}/100"
        if ctx.risk_score >= 70:
            pieces.append(f"{score}: banii sunt bine împărțiți între tipuri de active.")
        elif ctx.risk_score >= 40:
            pieces.append(f"{score}. Un al doilea tip de activ ar reduce riscul de concentrare.")
        else:
            pieces.append(
                f"{score}. Portofoliul este foarte concentrat: o singură lună proastă îți poate "
                "schimba mult averea netă."
            )
    return " ".join(pieces)
