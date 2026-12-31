from datetime import date, timedelta
from typing import Any

import pytest
from django.contrib.auth import get_user_model
from django.test import Client
from django.urls import reverse
from django.utils import timezone

from .models import HomeLocation, Planogram, PlanogramUpdate, Product, Store

pytestmark = pytest.mark.django_db

UPC_A = "012345678905"
UPC_B = "036000291452"
UPC_C = "843740198695"
CUTOFF = date(2025, 7, 19)


@pytest.fixture
def store() -> Store:
    return Store.objects.create(name="T1000")


@pytest.fixture
def first_planogram(store: Store) -> Planogram:
    return Planogram.objects.create(name="Planogram 1", store=store)


@pytest.fixture
def second_planogram() -> Planogram:
    other_store = Store.objects.create(name="T2000")
    return Planogram.objects.create(name="Planogram 2", store=other_store)


@pytest.fixture
def superuser_client() -> Client:
    client = Client()
    client.force_login(get_user_model().objects.create_superuser(username="carryover_admin"))
    return client


def create_product(
    upc: str,
    *placements: tuple[Planogram, str],
    name: str = "Catty Harry",
    date_created: date = CUTOFF,
) -> Product:
    product = Product.objects.create(upc=upc, name=name, date_created=date_created)
    for planogram, location_name in placements:
        home_location, _is_new = HomeLocation.objects.get_or_create(
            name=location_name, planogram=planogram
        )
        product.home_locations.add(home_location)
    return product


def get_preview(client: Client, created_since: str = CUTOFF.isoformat()) -> Any:
    return client.get(
        reverse("product_locator:get_same_name_carryover_preview"),
        data={"created_since": created_since},
        headers={"accept": "application/json"},
    )


def get_previewed_groups(client: Client) -> list[dict[str, Any]]:
    response = get_preview(client)
    assert response.status_code == 200
    groups: list[dict[str, Any]] = response.json()["groups"]
    return groups


def summarize_gains(groups: list[dict[str, Any]]) -> list[dict[str, list[tuple[str, str]]]]:
    """
    Each group as {upc: [(planogram name, location name), ...]}.
    """
    return [
        {
            member["product"]["upc"]: [
                (gain["home_location"]["planogram"]["name"], gain["home_location"]["name"])
                for gain in member["gains"]
            ]
            for member in group["members"]
        }
        for group in groups
    ]


def test_preview_shows_each_product_gaining_the_others_home_locations_across_stores(
    superuser_client: Client, first_planogram: Planogram, second_planogram: Planogram
) -> None:
    create_product(UPC_A, (first_planogram, "A1"))
    create_product(UPC_B, (second_planogram, "C4"))

    groups = get_previewed_groups(superuser_client)

    assert [group["name"] for group in groups] == ["Catty Harry"]
    assert summarize_gains(groups) == [
        {UPC_A: [("Planogram 2", "C4")], UPC_B: [("Planogram 1", "A1")]}
    ]


def test_preview_shares_different_spots_in_the_same_planogram(
    superuser_client: Client, first_planogram: Planogram
) -> None:
    create_product(UPC_A, (first_planogram, "A10"))
    create_product(UPC_B, (first_planogram, "A2"))
    create_product(UPC_C)

    assert summarize_gains(get_previewed_groups(superuser_client)) == [
        {
            UPC_A: [("Planogram 1", "A2")],
            UPC_B: [("Planogram 1", "A10")],
            UPC_C: [("Planogram 1", "A2"), ("Planogram 1", "A10")],
        }
    ]


def test_preview_ignores_products_created_before_the_date(
    superuser_client: Client, first_planogram: Planogram, second_planogram: Planogram
) -> None:
    create_product(UPC_A, (first_planogram, "A1"))
    create_product(UPC_B)
    create_product(UPC_C, (second_planogram, "C4"), date_created=CUTOFF - timedelta(days=1))

    assert summarize_gains(get_previewed_groups(superuser_client)) == [
        {UPC_A: [], UPC_B: [("Planogram 1", "A1")]}
    ]


def test_preview_ignores_outdated_planograms(
    superuser_client: Client, first_planogram: Planogram, store: Store
) -> None:
    yesterday = timezone.localdate() - timedelta(days=1)
    outdated_planogram = Planogram.objects.create(
        name="Last Season", store=store, date_start=yesterday, date_end=yesterday
    )
    create_product(UPC_A, (first_planogram, "A1"), (outdated_planogram, "B2"))
    create_product(UPC_B)

    assert summarize_gains(get_previewed_groups(superuser_client)) == [
        {UPC_A: [], UPC_B: [("Planogram 1", "A1")]}
    ]


def test_preview_matches_names_regardless_of_case_and_whitespace(
    superuser_client: Client, first_planogram: Planogram
) -> None:
    create_product(UPC_A, (first_planogram, "A1"), name="Catty Harry")
    create_product(UPC_B, name=" catty   HARRY ")

    assert len(get_previewed_groups(superuser_client)) == 1


@pytest.mark.parametrize(("name_a", "name_b"), [("", ""), ("  ", ""), ("Cat Box", "Dog Box")])
def test_preview_never_matches_blank_or_different_names(
    superuser_client: Client, first_planogram: Planogram, name_a: str, name_b: str
) -> None:
    create_product(UPC_A, (first_planogram, "A1"), name=name_a)
    create_product(UPC_B, name=name_b)

    assert get_previewed_groups(superuser_client) == []


def test_preview_leaves_out_groups_that_already_match(
    superuser_client: Client, first_planogram: Planogram
) -> None:
    create_product(UPC_A, (first_planogram, "A1"))
    create_product(UPC_B, (first_planogram, "A1"))

    assert get_previewed_groups(superuser_client) == []


def test_preview_flags_planograms_with_a_pending_update(
    superuser_client: Client, first_planogram: Planogram, second_planogram: Planogram
) -> None:
    create_product(UPC_A, (first_planogram, "A1"), (second_planogram, "C4"))
    create_product(UPC_B)
    PlanogramUpdate.objects.create(label="Reset", planogram=first_planogram, new_plano={"A1": {}})
    PlanogramUpdate.objects.create(
        label="Old reset",
        planogram=second_planogram,
        new_plano={"A1": {}},
        status=PlanogramUpdate.Status.APPLIED,
    )

    (group,) = get_previewed_groups(superuser_client)

    gains = [gain for member in group["members"] for gain in member["gains"]]
    assert {
        gain["home_location"]["planogram"]["name"]: gain["has_pending_update"] for gain in gains
    } == {"Planogram 1": True, "Planogram 2": False}


@pytest.mark.parametrize("created_since", ["", "yesterday", "2025-02-30"])
def test_preview_refuses_an_invalid_date(superuser_client: Client, created_since: str) -> None:
    response = get_preview(superuser_client, created_since)

    assert response.status_code == 400
    assert response.json() == ["Enter a valid date."]


def test_preview_refuses_a_regular_user(client: Client) -> None:
    client.force_login(get_user_model().objects.create_user(username="regular"))

    assert get_preview(client).status_code == 403


def approve(groups: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """
    The previewed groups as the client sends them back.
    """
    return [
        {
            "members": [
                {
                    "product_id": member["product"]["pk"],
                    "home_location_ids": [gain["home_location"]["pk"] for gain in member["gains"]],
                }
                for member in group["members"]
            ]
        }
        for group in groups
    ]


def post_apply(client: Client, groups: list[dict[str, Any]], **overrides: Any) -> Any:
    return client.post(
        reverse("product_locator:apply_same_name_carryover"),
        data={"created_since": CUTOFF.isoformat(), "groups": approve(groups), **overrides},
        content_type="application/json",
        headers={"accept": "application/json"},
    )


def placements_of(product: Product) -> set[tuple[str, str]]:
    return set(product.home_locations.values_list("planogram__name", "name"))


def test_apply_gives_each_product_the_groups_home_locations(
    superuser_client: Client, first_planogram: Planogram, second_planogram: Planogram
) -> None:
    product_a = create_product(UPC_A, (first_planogram, "A1"))
    product_b = create_product(UPC_B, (second_planogram, "C4"))

    response = post_apply(superuser_client, get_previewed_groups(superuser_client))

    assert response.status_code == 200
    assert response.json() == {"num_products_changed": 2, "num_home_locations_gained": 2}
    expected_placements = {("Planogram 1", "A1"), ("Planogram 2", "C4")}
    assert placements_of(product_a) == expected_placements
    assert placements_of(product_b) == expected_placements
    assert get_previewed_groups(superuser_client) == []


def test_apply_leaves_unapproved_groups_alone(
    superuser_client: Client, first_planogram: Planogram
) -> None:
    create_product(UPC_A, (first_planogram, "A1"), name="Cat Box")
    cat_box_sibling = create_product(UPC_B, name="Cat Box")
    create_product(UPC_C, (first_planogram, "B2"), name="Dog Box")
    dog_box_sibling = create_product("843740135607", name="Dog Box")

    groups = get_previewed_groups(superuser_client)
    response = post_apply(
        superuser_client, [group for group in groups if group["name"] == "Cat Box"]
    )

    assert response.status_code == 200
    assert placements_of(cat_box_sibling) == {("Planogram 1", "A1")}
    assert placements_of(dog_box_sibling) == set()


def test_apply_refuses_everything_when_one_group_changed_since_the_preview(
    superuser_client: Client, first_planogram: Planogram
) -> None:
    create_product(UPC_A, (first_planogram, "A1"), name="Cat Box")
    cat_box_sibling = create_product(UPC_B, name="Cat Box")
    changed_product = create_product(UPC_C, (first_planogram, "B2"), name="Dog Box")
    dog_box_sibling = create_product("843740135607", name="Dog Box")
    groups = get_previewed_groups(superuser_client)

    changed_product.home_locations.add(
        HomeLocation.objects.create(name="D5", planogram=first_planogram)
    )
    response = post_apply(superuser_client, groups)

    assert response.status_code == 400
    assert "Preview again" in response.json()[0]
    assert placements_of(cat_box_sibling) == set()
    assert placements_of(dog_box_sibling) == set()


def test_apply_refuses_a_home_location_deleted_since_the_preview(
    superuser_client: Client, first_planogram: Planogram
) -> None:
    create_product(UPC_A, (first_planogram, "A1"))
    sibling = create_product(UPC_B)
    groups = get_previewed_groups(superuser_client)

    first_planogram.locations.all().delete()
    response = post_apply(superuser_client, groups)

    assert response.status_code == 400
    assert placements_of(sibling) == set()


def test_apply_ignores_changes_to_an_unapproved_group(
    superuser_client: Client, first_planogram: Planogram
) -> None:
    create_product(UPC_A, (first_planogram, "A1"), name="Cat Box")
    cat_box_sibling = create_product(UPC_B, name="Cat Box")
    groups = get_previewed_groups(superuser_client)

    create_product(UPC_C, (first_planogram, "B2"), name="Dog Box")
    create_product("843740135607", name="Dog Box")
    response = post_apply(superuser_client, groups)

    assert response.status_code == 200
    assert placements_of(cat_box_sibling) == {("Planogram 1", "A1")}


def test_apply_refuses_an_empty_selection(superuser_client: Client) -> None:
    response = post_apply(superuser_client, [])

    assert response.status_code == 400
    assert response.json() == ["Choose at least one product name."]


def test_apply_refuses_an_invalid_date(superuser_client: Client) -> None:
    response = post_apply(superuser_client, [], created_since="yesterday")

    assert response.status_code == 400
    assert response.json() == ["Enter a valid date."]


def test_apply_refuses_a_regular_user(client: Client) -> None:
    client.force_login(get_user_model().objects.create_user(username="regular"))

    assert post_apply(client, []).status_code == 403
