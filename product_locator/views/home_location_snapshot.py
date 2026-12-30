from django.utils import timezone

from ..home_locations import get_products_with_home_locations_at
from ..models import Planogram, Store
from .interfaces_response import THomeLocationSnapshot


def take_home_location_snapshot(store: Store) -> THomeLocationSnapshot:
    # Timed before the queries, so the snapshot never claims to be newer than its data
    taken_at_ms = int(timezone.now().timestamp() * 1000)

    return THomeLocationSnapshot(
        taken_at_ms=taken_at_ms,
        products=list(get_products_with_home_locations_at(store)),
        planograms=list(Planogram.objects.current_at(store).order_by("-date_start")),
    )
