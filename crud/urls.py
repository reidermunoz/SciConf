"""
URL configuration for crud project.

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/6.1/topics/http/urls/
Examples:
Function views
    1. Add an import:  from my_app import views
    2. Add a URL to urlpatterns:  path('', views.home, name='home')
Class-based views
    1. Add an import:  from other_app.views import Home
    2. Add a URL to urlpatterns:  path('', Home.as_view(), name='home')
Including another URLconf
    1. Import the include() function: from django.urls import include, path
    2. Add a URL to urlpatterns:  path('blog/', include('blog.urls'))
"""
from django.contrib import admin
from django.urls import path, include, re_path
from django.conf import settings
from django.conf.urls.static import static
from django.views.static import serve
from articles.views import NotificationViewSet

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/notifications/', NotificationViewSet.as_view({'get': 'list'}), name='api-notifications-list'),
    path('api/notifications/<int:pk>/', NotificationViewSet.as_view({'delete': 'destroy'}), name='api-notifications-detail'),
    path('api/notifications/<int:pk>/read/', NotificationViewSet.as_view({'patch': 'mark_read'}), name='api-notifications-read'),
    path('api/notifications/mark-all-read/', NotificationViewSet.as_view({'post': 'mark_all_read'}), name='api-notifications-mark-all-read'),
    path('api/notifications/clear/', NotificationViewSet.as_view({'delete': 'clear_all'}), name='api-notifications-clear'),
    path('api/v1/', include([
        path('', include('users.urls')),
        path('', include('articles.urls')),
    ])),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
elif getattr(settings, 'SERVE_MEDIA', False):
    urlpatterns += [
        re_path(r'^media/(?P<path>.*)$', serve, {'document_root': settings.MEDIA_ROOT}),
    ]
