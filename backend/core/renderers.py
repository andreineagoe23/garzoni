"""JSON renderer that answers in the app's language."""

from rest_framework.renderers import JSONRenderer

from core.messages_ro import to_romanian

# Top-level keys whose text the apps show to the user as is.
_MESSAGE_KEYS = {"error", "detail", "message", "feedback", "hint", "response", "warnings"}
# Machine-readable even inside an error body.
_CODE_KEYS = {"code", "reason", "feature", "flag"}


def _translate(value):
    if isinstance(value, str):
        return to_romanian(value)
    if isinstance(value, (list, tuple)):
        return [_translate(item) for item in value]
    if isinstance(value, dict):
        return {key: item if key in _CODE_KEYS else _translate(item) for key, item in value.items()}
    return value


def localize_payload(data, language: str, is_error: bool):
    """Copy of a response body with known messages in ``language``."""
    if language != "ro":
        return data
    if is_error:
        return _translate(data)
    if isinstance(data, dict):
        return {
            key: _translate(value) if key in _MESSAGE_KEYS else value for key, value in data.items()
        }
    return data


class LocalizedJSONRenderer(JSONRenderer):
    def render(self, data, accepted_media_type=None, renderer_context=None):
        from education.utils import get_request_language

        context = renderer_context or {}
        response = context.get("response")
        data = localize_payload(
            data,
            get_request_language(context.get("request")),
            is_error=getattr(response, "status_code", 200) >= 400,
        )
        return super().render(data, accepted_media_type, renderer_context)
