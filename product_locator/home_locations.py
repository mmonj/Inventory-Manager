import logging
from typing import NamedTuple

from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Prefetch, QuerySet

from server.utils.typedefs import TFailure, TResult, TSuccess

from . import home_location_names
from .models import HomeLocation, Planogram, Product, Store
from .product_names import normalize_product_name
from .types import IImportedProductInfo

logger = logging.getLogger("main_logger")


class TPlacement(NamedTuple):
    location_name: str
    product: Product


def get_products_with_home_locations_at(store: Store) -> QuerySet[Product]:
    """
    Every product, each with only its home locations at the store.
    """
    return Product.objects.prefetch_related(
        Prefetch(
            "home_locations",
            queryset=HomeLocation.objects.filter(planogram__store=store)
            .select_related("planogram")
            .order_by("-planogram__date_start"),
        )
    )


def find_or_create_product(upc: str, name: str = "") -> TResult[Product, list[str]]:
    """
    The name is used only when creating the Product. An existing Product keeps its name.
    """
    try:
        product, _is_new_product = Product.objects.get_or_create(upc=upc, defaults={"name": name})
    except ValidationError as ex:
        # A rival request can create the UPC after the lookup, and Product.save's full_clean then
        # reports it as a duplicate
        rival_product = Product.objects.filter(upc=upc).first()
        if rival_product is not None:
            return TSuccess(rival_product)

        return TFailure(ex.messages)

    return TSuccess(product)


def clear_planogram(planogram: Planogram) -> TResult[int, list[str]]:
    """
    Removes all of the planogram's home locations. Returns how many products that took off it.
    """
    with transaction.atomic():
        num_products_removed = (
            Product.objects.filter(home_locations__planogram=planogram).distinct().count()
        )
        planogram.locations.all().delete()

    logger.info("Cleared planogram '%s' of %d product(s)", planogram, num_products_removed)

    return TSuccess(num_products_removed)


def get_planogram_placements(planogram: Planogram) -> list[TPlacement]:
    """
    Every home location and product pair in the planogram, ordered by location, name and UPC.
    """
    placements = [
        TPlacement(home_location.name, product)
        for home_location in planogram.locations.prefetch_related("products")
        for product in home_location.products.all()
    ]

    return sorted(
        placements,
        key=lambda placement: (
            home_location_names.natural_sort_key(placement.location_name),
            placement.product.name.casefold(),
            placement.product.upc,
        ),
    )


def assign_home_location(
    upc: str, product_name: str, location_name: str, planogram: Planogram, store: Store
) -> TResult[HomeLocation, list[str]]:
    """
    Places a product at a home location, creating either if needed. A refusal writes nothing.
    """
    normalized_location_name = home_location_names.normalize_location_name(location_name)
    if not home_location_names.is_valid_home_location_name(normalized_location_name):
        return TFailure(
            [f"'{location_name}' is not a valid location. Use a letter and 1-3 digits, like A15."]
        )

    planogram_refusal = planogram.get_refusal_at(store)
    if planogram_refusal is not None:
        return TFailure([planogram_refusal])

    with transaction.atomic():
        product_result = find_or_create_product(upc, normalize_product_name(product_name))
        if not product_result.ok:
            return product_result

        home_location, _is_new_home_location = HomeLocation.objects.get_or_create(
            name=normalized_location_name, planogram=planogram
        )
        logger.info("Adding location '%s' to product '%s'", home_location, product_result.value)
        product_result.value.home_locations.add(home_location)

    return TSuccess(home_location)


def carry_over_home_locations(
    upc: str, older_product: Product, planogram_ids: list[int], store: Store
) -> TResult[Product, list[str]]:
    """
    Gives the Product at `upc` the home locations `older_product` has in the chosen planograms,
    creating it with the older name if needed. The older Product keeps its home locations.
    A refusal of any chosen planogram refuses the whole request and writes nothing.
    """
    if not planogram_ids:
        return TFailure(["Choose at least one planogram."])

    planograms = Planogram.objects.in_bulk(planogram_ids)
    older_home_locations = list(older_product.home_locations.filter(planogram_id__in=planogram_ids))
    older_planogram_ids = {home_location.planogram_id for home_location in older_home_locations}

    planogram_refusals: list[str] = []
    for planogram_id in planogram_ids:
        planogram = planograms.get(planogram_id)
        if planogram is None:
            planogram_refusals.append(f"Planogram with ID {planogram_id} not found.")
            continue

        planogram_refusal = planogram.get_refusal_at(store)
        if planogram_refusal is not None:
            planogram_refusals.append(planogram_refusal)
        elif planogram_id not in older_planogram_ids:
            planogram_refusals.append(
                f"Planogram '{planogram.name}' no longer holds '{older_product.name}'."
            )

    if planogram_refusals:
        return TFailure(planogram_refusals)

    with transaction.atomic():
        product_result = find_or_create_product(upc, older_product.name)
        if not product_result.ok:
            return product_result

        logger.info(
            "Carrying over home locations from '%s' to '%s'", older_product, product_result.value
        )
        product_result.value.home_locations.add(*older_home_locations)

    return product_result


def check_new_products(product_list: list[IImportedProductInfo]) -> TResult[None, list[str]]:
    """
    Validates every product that doesn't exist yet. Writes nothing.
    """
    product_errors: list[str] = []
    for product_data in product_list:
        if Product.objects.filter(upc=product_data["upc"]).exists():
            continue

        try:
            Product(upc=product_data["upc"], name=product_data["name"]).full_clean(
                validate_unique=False
            )
        except ValidationError as ex:
            logger.exception("Errors in creating new product: %s", ex.messages)
            product_errors.extend(
                f"{' '.join(product_data.values())}: {msg}"  # type:ignore [arg-type]
                for msg in ex.messages
            )

    if product_errors:
        return TFailure(product_errors)

    return TSuccess(None)


def add_location_records(
    product_list: list[IImportedProductInfo],
    planogram: Planogram,
) -> TResult[None, list[str]]:
    """
    Validates every new product before writing anything. If any product is invalid, no
    HomeLocation/Product/relation writes from this call are persisted (all-or-nothing import).
    """
    check_result = check_new_products(product_list)
    if not check_result.ok:
        return check_result

    with transaction.atomic():
        new_locations = [
            HomeLocation(name=product_data["location"], planogram=planogram)
            for product_data in product_list
        ]

        logger.info("Bulk creating %d new locations", len(new_locations))

        HomeLocation.objects.bulk_create(new_locations, 100, ignore_conflicts=True)
        home_locations: dict[str, HomeLocation] = {
            loc.name: loc for loc in planogram.locations.all()
        }

        for product_data in product_list:
            product = Product.objects.filter(upc=product_data["upc"]).first()
            if product is None:
                product = Product.objects.create(upc=product_data["upc"], name=product_data["name"])

            home_location = home_locations.get(product_data["location"])
            if home_location is None:
                continue

            product.home_locations.add(home_location)

    return TSuccess(None)
