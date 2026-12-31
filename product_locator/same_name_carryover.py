import logging
from collections import defaultdict
from collections.abc import Iterable
from datetime import date
from typing import NamedTuple

from django.db import transaction
from django.db.models import Prefetch

from server.utils.typedefs import TFailure, TResult, TSuccess

from .home_location_names import natural_sort_key
from .models import HomeLocation, Planogram, Product
from .product_names import normalize_product_name

logger = logging.getLogger("main_logger")


class TGainedPlacement(NamedTuple):
    product_id: int
    home_location_id: int


# Everything one group would gain
TGroupGains = frozenset[TGainedPlacement]


class TCarryoverMember(NamedTuple):
    product: Product
    # The group's home locations this product doesn't have yet
    gained_home_locations: list[HomeLocation]


class TCarryoverGroup(NamedTuple):
    name: str
    members: list[TCarryoverMember]

    @property
    def gains(self) -> TGroupGains:
        return frozenset(
            TGainedPlacement(product_id=member.product.pk, home_location_id=home_location.pk)
            for member in self.members
            for home_location in member.gained_home_locations
        )


class TAppliedCarryover(NamedTuple):
    num_products_changed: int
    num_home_locations_gained: int


def parse_created_since(created_since: str) -> TResult[date, list[str]]:
    try:
        return TSuccess(date.fromisoformat(created_since))
    except ValueError:
        return TFailure(["Enter a valid date."])


def find_carryover_groups(created_since: date) -> list[TCarryoverGroup]:
    """
    Every group of same-name products created on or after the date where at least one product lacks
    a home location another one has. Only home locations in current planograms count.
    """
    products = (
        Product.objects.filter(date_created__gte=created_since)
        .order_by("upc")
        .prefetch_related(
            Prefetch(
                "home_locations",
                queryset=HomeLocation.objects.filter(
                    planogram__in=Planogram.objects.current()
                ).select_related("planogram__store"),
            )
        )
    )

    products_by_name: defaultdict[str, list[Product]] = defaultdict(list)
    for product in products:
        products_by_name[normalize_product_name(product.name).casefold()].append(product)

    # Products without a name have nothing to be matched on
    products_by_name.pop("", None)

    groups = [
        _build_group(same_name_products)
        for _name, same_name_products in sorted(products_by_name.items())
    ]

    return [group for group in groups if group.gains]


def apply_same_name_carryover(
    created_since: date, approved_groups: Iterable[TGroupGains]
) -> TResult[TAppliedCarryover, list[str]]:
    """
    Gives products the home locations approved in the preview. Writes nothing if any approved
    group's gains are no longer what the preview showed.
    """
    approved_group_set = set(approved_groups)
    if not approved_group_set:
        return TFailure(["Choose at least one product name."])

    approved_gains = {gain for group_gains in approved_group_set for gain in group_gains}

    with transaction.atomic():
        # Locked before comparing, so none can be deleted between the comparison and the write
        product_ids = {gain.product_id for gain in approved_gains}
        home_location_ids = {gain.home_location_id for gain in approved_gains}
        list(
            HomeLocation.objects.select_for_update().filter(pk__in=home_location_ids).order_by("pk")
        )
        products = {
            product.pk: product
            for product in Product.objects.select_for_update()
            .filter(pk__in=product_ids)
            .order_by("pk")
        }

        current_group_set = {group.gains for group in find_carryover_groups(created_since)}
        if not approved_group_set <= current_group_set:
            return TFailure(
                ["Products or planograms changed since the preview. Preview again before applying."]
            )

        gained_ids_by_product: defaultdict[int, list[int]] = defaultdict(list)
        for gain in approved_gains:
            gained_ids_by_product[gain.product_id].append(gain.home_location_id)

        for product_id, gained_ids in gained_ids_by_product.items():
            products[product_id].home_locations.add(*gained_ids)

    logger.info(
        "Same-name carryover gave %d product(s) %d home location(s)",
        len(gained_ids_by_product),
        len(approved_gains),
    )

    return TSuccess(TAppliedCarryover(len(gained_ids_by_product), len(approved_gains)))


def _build_group(products: list[Product]) -> TCarryoverGroup:
    group_home_locations = sorted(
        {home_location for product in products for home_location in product.home_locations.all()},
        key=_home_location_sort_key,
    )

    members: list[TCarryoverMember] = []
    for product in products:
        held_home_locations = set(product.home_locations.all())
        members.append(
            TCarryoverMember(
                product=product,
                gained_home_locations=[
                    home_location
                    for home_location in group_home_locations
                    if home_location not in held_home_locations
                ],
            )
        )

    return TCarryoverGroup(name=normalize_product_name(products[0].name), members=members)


def _home_location_sort_key(
    home_location: HomeLocation,
) -> tuple[str, str, int, tuple[tuple[str, int], ...]]:
    planogram = home_location.planogram
    store_name = planogram.store.name if planogram.store is not None else ""

    return (store_name, planogram.name, planogram.pk, natural_sort_key(home_location.name))
