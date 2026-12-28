"""Romanian copy for the onboarding text the API sends (questions, goals, plan sentence).

Keyed by the English string, so an edited or missing entry falls back to English.
"""

_RO = {
    # Questions and answers (onboarding.views.DEFAULT_QUESTIONNAIRE_STRUCTURE)
    "Goals": "Obiective",
    "What's your top money goal right now?": "Care e principalul tău obiectiv financiar acum?",
    "Build a budget": "Să-mi fac un buget",
    "Pay down debt": "Să scap de datorii",
    "Grow savings": "Să economisesc mai mult",
    "Start investing": "Să încep să investesc",
    "What's your biggest challenge?": "Care e cea mai mare provocare a ta?",
    "Overspending": "Cheltuiesc prea mult",
    "No clear plan": "Nu am un plan clar",
    "Debt": "Datoriile",
    "Low confidence": "Nu am încredere în mine",
    "When do you want to see progress?": "Când vrei să vezi progres?",
    "30 days": "În 30 de zile",
    "3 months": "În 3 luni",
    "6 months": "În 6 luni",
    "A year": "Într-un an",
    "Quick snapshot": "Situația ta pe scurt",
    "How do you get paid?": "Cum îți primești banii?",
    "Steady paycheck": "Salariu fix",
    "Variable / freelance": "Venit variabil / freelance",
    "Student": "Student",
    "Other": "Altfel",
    "How do you manage money today?": "Cum îți gestionezi banii acum?",
    "I don't track it": "Nu îi urmăresc",
    "Basic tracking": "Îi urmăresc în mare",
    "App or spreadsheet": "Într-o aplicație sau un tabel",
    "Strict budget plan": "Cu un buget strict",
    "How do you prefer to learn?": "Cum preferi să înveți?",
    "Quick lessons": "Lecții scurte",
    "Deep dives": "Explicații detaliate",
    "Interactive": "Interactiv",
    "Videos & visuals": "Video și imagini",
}

# Goal chips and the plan sentence, keyed by goal (onboarding.plan_summary.GOAL_LABELS).
_RO_GOALS = {
    "save": "Economii",
    "savings": "Economii mai mari",
    "emergency": "Fond de urgență",
    "invest": "Primele investiții",
    "wealth": "Avere pe termen lung",
    "portfolio": "Portofoliu mai mare",
    "debt": "Fără datorii",
    "loan": "Credite achitate",
    "mortgage": "Credit ipotecar",
    "retirement": "Pensie",
    "education": "Educație",
    "other": "Obiectivul tău financiar",
    "budget": "Un buget",
    "overspending": "Cheltuieli sub control",
    "no_plan": "Un plan financiar",
    "confidence": "Mai multă încredere",
}

_RO_OUTCOMES = {
    "debt": "vei avea un plan clar ca să-ți achiți datoriile",
    "loan": "vei avea un plan clar ca să-ți achiți creditele",
    "mortgage": "vei avea un plan pentru creditul ipotecar",
    "save": "vei avea economii care cresc constant",
    "savings": "vei avea economii care cresc constant",
    "emergency": "vei avea un fond de urgență care prinde contur",
    "invest": "vei avea încredere să faci primele investiții",
    "portfolio": "vei avea un plan ca să-ți crești portofoliul",
    "wealth": "vei fi pe drumul cel bun spre o avere durabilă",
    "retirement": "vei avea un plan de pensie pus în mișcare",
    "education": "vei avea un plan pentru costurile educației",
    "budget": "vei avea un buget pe care chiar îl poți respecta",
    "overspending": "vei avea cheltuielile sub control",
    "no_plan": "vei avea un plan financiar clar",
    "confidence": "vei avea încredere în deciziile tale despre bani",
    "other": "vei fi mai aproape de obiectivul tău financiar",
}
_RO_DEFAULT_OUTCOME = "vei avea un plan bun pentru obiectivele tale financiare"

_RO_MONTHS = (
    "ianuarie februarie martie aprilie mai iunie "
    "iulie august septembrie octombrie noiembrie decembrie"
).split()

_TEXT_KEYS = {"text", "label", "title", "section_title", "question", "answer"}


def localize_questionnaire(value, language):
    """Copy of a question / section-summary payload with its display strings translated."""
    if language != "ro":
        return value
    if isinstance(value, list):
        return [localize_questionnaire(item, language) for item in value]
    if isinstance(value, dict):
        return {
            key: (
                _RO.get(item, item)
                if key in _TEXT_KEYS and isinstance(item, str)
                else localize_questionnaire(item, language)
            )
            for key, item in value.items()
        }
    return value


def goal_label(key, english, language):
    return _RO_GOALS.get(key, english) if language == "ro" else english


def outcome_sentence(key, target, english, language):
    if language != "ro":
        return english
    month = f"{_RO_MONTHS[target.month - 1]} {target.year}"
    return f"Până în {month}, {_RO_OUTCOMES.get(key, _RO_DEFAULT_OUTCOME)}."
