from typing import Literal, NamedTuple

from reactivated import Pick, interface

from ..models import HomeLocation, Planogram, PlanogramUpdate, Product, ProductScanAudit


@interface
class IProductLocatorProduct(NamedTuple):
    product: Pick[Product, "pk", "upc", "name", "date_created"]


@interface
class MatchingProducts(NamedTuple):
    products: list[
        Pick[
            Product,
            "pk",
            "upc",
            "name",
            "home_locations.pk",
            "home_locations.name",
            "home_locations.planogram.pk",
            "home_locations.planogram.name",
            "home_locations.planogram.plano_type_info",
            "home_locations.display_name",
        ]
    ]


# A product with only its home locations at one store
TProductAtStore = Pick[
    Product,
    Literal[
        "upc",
        "name",
        "home_locations.pk",
        "home_locations.name",
        "home_locations.planogram.name",
        "home_locations.planogram.is_outdated",
        "home_locations.planogram.plano_type_info",
    ],
]


class THomeLocationSnapshot(NamedTuple):
    # Milliseconds since the epoch, as JS counts them
    taken_at_ms: int
    # Every product, so a UPC with no product can be told apart from one with no home location here
    products: list[TProductAtStore]
    # The store's current planograms, newest first
    planograms: list[Pick[Planogram, "pk", "name"]]


@interface
class IHomeLocationSnapshot(NamedTuple):
    snapshot: THomeLocationSnapshot


@interface
class ISavedProduct(NamedTuple):
    product: TProductAtStore


@interface
class IScanAuditCreation(NamedTuple):
    scan_audit: Pick[ProductScanAudit, "pk", "product_type", "datetime_created"]


class TStorePlanogram(NamedTuple):
    planogram: Pick[
        Planogram,
        "pk",
        "name",
        "date_start",
        "date_end",
        "is_outdated",
        "plano_type_info",
    ]
    product_count: int
    has_pending_update: bool


@interface
class IPlanogramsByStore(NamedTuple):
    planograms: list[TStorePlanogram]


@interface
class IProductLocations(NamedTuple):
    product: Pick[
        Product,
        "pk",
        "upc",
        "name",
        "date_created",
        "home_locations.pk",
        "home_locations.name",
        "home_locations.planogram.pk",
        "home_locations.planogram.name",
        "home_locations.planogram.date_start",
        "home_locations.planogram.date_end",
        "home_locations.planogram.is_outdated",
        "home_locations.planogram.plano_type_info",
    ]


@interface
class ISuccess(NamedTuple):
    success: bool


@interface
class IPlanogramCleared(NamedTuple):
    num_products_removed: int


class TPlanogramProductRow(NamedTuple):
    location_name: str
    product: Pick[Product, "pk", "upc", "name"]


@interface
class IPlanogramProducts(NamedTuple):
    rows: list[TPlanogramProductRow]
    num_products: int
    num_locations: int


@interface
class IPlanogramUpdateApplied(NamedTuple):
    planogram_update: Pick[
        PlanogramUpdate,
        "pk",
        "label",
        "planogram.pk",
        "planogram.name",
    ]
    num_locations_removed: int
    num_locations_added: int


@interface
class IPlanogramEdited(NamedTuple):
    planogram: Pick[Planogram, "pk", "name"]
    num_products: int
    planogram_update: Pick[PlanogramUpdate, "pk", "label"] | None


@interface
class IPlanogramCreated(NamedTuple):
    planogram: Pick[Planogram, "pk", "name", "date_start", "date_end", "plano_type_info"]
    num_products: int


class TCarryoverGain(NamedTuple):
    home_location: Pick[
        HomeLocation, "pk", "name", "planogram.pk", "planogram.name", "planogram.store.name"
    ]
    # Applying the planogram's pending update replaces its layout, which may undo this gain
    has_pending_update: bool


class TCarryoverPreviewMember(NamedTuple):
    product: Pick[Product, "pk", "upc"]
    gains: list[TCarryoverGain]


class TCarryoverPreviewGroup(NamedTuple):
    name: str
    members: list[TCarryoverPreviewMember]


@interface
class ISameNameCarryoverPreview(NamedTuple):
    groups: list[TCarryoverPreviewGroup]


@interface
class ISameNameCarryoverApplied(NamedTuple):
    num_products_changed: int
    num_home_locations_gained: int
