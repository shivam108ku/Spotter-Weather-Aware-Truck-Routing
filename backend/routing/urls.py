"""URL routing for the routing app."""

from django.urls import path

from routing.views import AnalyzeRoutesView, GeocodeView, HealthView

urlpatterns = [
    path("health/", HealthView.as_view(), name="health"),
    path("geocode/", GeocodeView.as_view(), name="geocode"),
    path("routes/analyze/", AnalyzeRoutesView.as_view(), name="routes-analyze"),
]
