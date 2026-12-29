# gamification/serializers.py
from rest_framework import serializers

from core.media_url import absolute_file_field_url
from education.utils import get_request_language
from authentication.user_display import user_display_dict
from authentication.models import UserProfile
from gamification.badge_ro import badge_description, badge_name
from gamification.models import Badge, UserBadge, Mission, MissionCompletion


class BadgeSerializer(serializers.ModelSerializer):
    """
    Serializer for the Badge model.
    Represents badges that users can earn, including details such as name, description, image URL, criteria type, threshold, and badge level.
    """

    image_url = serializers.SerializerMethodField()

    class Meta:
        model = Badge
        fields = [
            "id",
            "name",
            "description",
            "image_url",
            "criteria_type",
            "criteria_slug",
            "threshold",
            "badge_level",
        ]

    def get_image_url(self, obj):
        """
        Returns the absolute URL of the badge image if it exists.
        """
        if obj.image:
            return absolute_file_field_url(self.context.get("request"), obj.image)
        return None

    def to_representation(self, instance):
        data = super().to_representation(instance)
        language = get_request_language(self.context.get("request"))
        data["name"] = badge_name(instance, language)
        data["description"] = badge_description(instance, language)
        return data


class UserBadgeSerializer(serializers.ModelSerializer):
    """
    Serializer for the UserBadge model.
    Represents badges earned by users, including details about the badge and the timestamp when it was earned.
    """

    badge = BadgeSerializer(read_only=True)

    class Meta:
        model = UserBadge
        fields = ["badge", "earned_at"]


class MissionCompletionSerializer(serializers.ModelSerializer):
    """
    Serializer for the MissionCompletion model.
    Tracks the progress and status of a user's mission, including goal type and target.
    """

    goal_type = serializers.CharField(source="mission.goal_type")
    target = serializers.SerializerMethodField()

    class Meta:
        model = MissionCompletion
        fields = ["id", "mission", "goal_type", "target", "progress", "status"]

    def get_target(self, obj):
        return obj.mission.goal_reference.get("target", 100) if obj.mission.goal_reference else 100


class LeaderboardSerializer(serializers.ModelSerializer):
    """
    Serializer for the leaderboard, representing user rankings based on points.
    Includes user details and their total points.
    """

    user = serializers.SerializerMethodField()
    xp_window = serializers.SerializerMethodField()

    class Meta:
        model = UserProfile
        fields = ["user", "points", "xp_window"]

    def get_user(self, obj):
        d = user_display_dict(obj.user, include_id=True, include_email=True)
        return {**d, "profile_avatar": obj.profile_avatar}

    def get_xp_window(self, obj):
        # Windowed XP (week/month) is attached by the view as a plain
        # attribute since it isn't a UserProfile model field; all-time
        # requests fall back to lifetime points.
        return getattr(obj, "xp_window", obj.points)
