import datetime
from typing import Any

import pytest
from django.db.models import QuerySet
from django.utils import timezone

from products import util
from products.models import WorkCycle

TODAY = datetime.date(2026, 12, 28)


@pytest.mark.django_db
def test_current_work_cycle_created_by_another_request_first(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Two requests at a rollover both see the work cycles missing, and the other one wins."""
    WorkCycle.objects.all().delete()
    WorkCycle.objects.create(
        start_date=datetime.date(2026, 11, 29), end_date=datetime.date(2026, 12, 12)
    )
    monkeypatch.setattr(timezone, "localdate", lambda: TODAY)

    other_request_work_cycles: list[WorkCycle] = []
    original_bulk_create = QuerySet.bulk_create

    def bulk_create_after_other_request(
        queryset: Any, work_cycles: list[WorkCycle], **kwargs: Any
    ) -> list[WorkCycle]:
        other_request_work_cycles.extend(
            WorkCycle.objects.create(start_date=work_cycle.start_date, end_date=work_cycle.end_date)
            for work_cycle in work_cycles
        )
        return original_bulk_create(queryset, work_cycles, **kwargs)

    monkeypatch.setattr(QuerySet, "bulk_create", bulk_create_after_other_request)

    current_work_cycle = util.get_current_work_cycle()

    assert current_work_cycle.pk == other_request_work_cycles[-1].pk
    assert current_work_cycle.start_date == datetime.date(2026, 12, 27)
    assert current_work_cycle.end_date == datetime.date(2027, 1, 9)
    assert WorkCycle.objects.count() == 3
