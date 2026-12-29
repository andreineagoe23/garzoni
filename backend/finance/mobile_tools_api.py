"""REST endpoints for React Native tools.

The web app uses TradingView embeds and client-side engines; mobile calls these
JSON routes under /api/.
"""

from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from education.utils import get_request_language


class EconomicCalendarMobileView(APIView):
    """Retired. App versions up to 1.2.4 still call it and show their load error.

    It used to return made-up events; newer versions embed the TradingView calendar.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(
            {
                "error": "Update the app to see the economic calendar.",
                "code": "calendar_retired",
            },
            status=status.HTTP_410_GONE,
        )


class NextStepsMobileView(APIView):
    """Contextual action queue computed from live user state (see
    finance.services.next_steps)."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        from finance.services.next_steps import build_next_steps

        return Response(build_next_steps(request.user, get_request_language(request)))


class NextStepCompleteMobileView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, step_id):
        from finance.services.next_steps import complete_next_step

        return Response(complete_next_step(request.user, step_id))
