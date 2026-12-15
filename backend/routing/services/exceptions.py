"""Domain and upstream service exceptions mapped to structured HTTP error responses."""


class ServiceError(Exception):
    """Base error for routing service failures."""

    status_code = 500

    def __init__(self, message: str, details: dict | None = None) -> None:
        super().__init__(message)
        self.message = message
        self.details = details or {}


class LocationNotFoundError(ServiceError):
    status_code = 404


class NoRouteFoundError(ServiceError):
    status_code = 404


class UpstreamTimeoutError(ServiceError):
    status_code = 504


class UpstreamServiceError(ServiceError):
    status_code = 502
