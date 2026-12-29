"""Romanian names and descriptions for badges.

Keyed by the English name stored on the row. Badges are edited in the admin, so an unknown
name, or a description that no longer matches, falls back to the stored English.
"""

_BADGES = {
    "First Steps": (
        "Primii pași",
        {"Complete your first lesson!": "Termină prima ta lecție!"},
    ),
    "Knowledge Seeker": (
        "Setea de cunoaștere",
        {"Complete 10 lessons!": "Termină 10 lecții!"},
    ),
    "Master Learner": (
        "Maestrul învățării",
        {"Complete 50 lessons!": "Termină 50 de lecții!"},
    ),
    "Course Finisher": (
        "Primul curs terminat",
        {"Complete your first course!": "Termină primul tău curs!"},
    ),
    "Certified Pro": (
        "Pro cu diplomă",
        {"Complete 5 courses!": "Termină 5 cursuri!"},
    ),
    "Elite Investor": (
        "Investitor de elită",
        {"Complete 10 courses!": "Termină 10 cursuri!"},
    ),
    "Daily Streak": (
        "Serie zilnică",
        {"Maintain a 3-day learning streak!": "Învață 3 zile la rând!"},
    ),
    "Weekly Warrior": (
        "Războinicul săptămânii",
        {"Maintain a 7-day learning streak!": "Învață 7 zile la rând!"},
    ),
    "Streak Legend": (
        "Legenda seriilor",
        {"Maintain a 30-day learning streak!": "Învață 30 de zile la rând!"},
    ),
    "Mission Starter": (
        "Prima misiune",
        {"Complete your first mission!": "Termină prima ta misiune!"},
    ),
    "Goal Achiever": (
        "Țintă atinsă",
        {"Complete 5 missions!": "Termină 5 misiuni!"},
    ),
    "Mission Master": (
        "Maestrul misiunilor",
        {"Complete 20 missions!": "Termină 20 de misiuni!"},
    ),
    "Savings Initiator": (
        "Primele economii",
        {"Save $100!": "Economisește 100 $!"},
    ),
    "Wealth Builder": (
        "Constructor de avere",
        {"Save $1,000!": "Economisește 1.000 $!"},
    ),
    "Financial Guru": (
        "Guru financiar",
        {"Save $10,000!": "Economisește 10.000 $!"},
    ),
    "First Investor": (
        "Prima investiție",
        {
            "Made your first virtual trade on Garzoni.": (
                "Ai făcut prima ta tranzacție virtuală pe Garzoni."
            )
        },
    ),
}


def badge_name(badge, language: str) -> str:
    if language != "ro" or badge.name not in _BADGES:
        return badge.name
    return _BADGES[badge.name][0]


def badge_description(badge, language: str) -> str:
    if language != "ro" or badge.name not in _BADGES:
        return badge.description
    return _BADGES[badge.name][1].get(badge.description, badge.description)
