from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import (
    ConferenceViewSet,
    ArticleViewSet, ArticleReviewViewSet, ConferenceDeadlineViewSet,
    ConferenceScheduleConfigViewSet, RoomViewSet,
    AgendaSessionViewSet, AgendaSlotViewSet, AgendaManagementViewSet,
    DashboardSummaryView, NotificationViewSet,
)

router = DefaultRouter()
router.register(r'conferences', ConferenceViewSet, basename='conference')
router.register(r'articles', ArticleViewSet, basename='article')
router.register(r'reviews', ArticleReviewViewSet, basename='review')
router.register(r'deadlines', ConferenceDeadlineViewSet, basename='deadline')
router.register(r'agenda/config', ConferenceScheduleConfigViewSet, basename='agenda-config')
router.register(r'agenda/rooms', RoomViewSet, basename='agenda-room')
router.register(r'agenda/sessions', AgendaSessionViewSet, basename='agenda-session')
router.register(r'agenda/slots', AgendaSlotViewSet, basename='agenda-slot')
router.register(r'agenda', AgendaManagementViewSet, basename='agenda')
router.register(r'notifications', NotificationViewSet, basename='notification')

urlpatterns = [
    path('dashboard/summary/', DashboardSummaryView.as_view(), name='dashboard-summary'),
    path('', include(router.urls)),
]