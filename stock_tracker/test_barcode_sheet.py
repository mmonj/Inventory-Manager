import json

import pytest
from django.contrib.auth import get_user_model
from django.test import Client
from django.urls import reverse

from products.models import BarcodeSheet, BrandParentCompany, Store, WorkCycle

pytestmark = pytest.mark.django_db


@pytest.fixture
def logged_in_client(client: Client) -> Client:
    user = get_user_model().objects.create_user(username="rep")
    client.force_login(user)
    return client


def test_barcode_sheet_renders_for_a_parent_company_without_logo_or_expanded_name(
    logged_in_client: Client,
) -> None:
    parent_company = BrandParentCompany.objects.create(
        short_name="acme", expanded_name=None, canonical_name="Acme Corp"
    )
    barcode_sheet = BarcodeSheet.objects.create(
        store=Store.objects.create(name="T1000"),
        parent_company=parent_company,
        work_cycle=WorkCycle.objects.create(),
    )

    response = logged_in_client.get(
        reverse("stock_tracker:get_barcode_sheet", args=[barcode_sheet.id]),
        {"sheet-type": "all-products"},
        # reactivated answers with the page props as JSON instead of server-rendering them
        HTTP_ACCEPT="application/json",
    )

    assert response.status_code == 200
    page_props = json.loads(response.content)["props"]
    rendered_parent_company = page_props["barcodeSheet"]["parent_company"]
    assert rendered_parent_company["third_party_logo_url"] is None
    assert rendered_parent_company["display_name"] == "acme"
