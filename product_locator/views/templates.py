from typing import NamedTuple

from reactivated import Pick, template

from ..models import Planogram, ProductScanAudit, Store, TPlanogramUpdateStatus
from ..types import TNewPlanoSnapshot, TOldPlanoSnapshot
from .interfaces_response import THomeLocationSnapshot


@template
class ProductLocatorIndex(NamedTuple):
    pass


@template
class ProductLocatorScanner(NamedTuple):
    stores: list[Pick[Store, "pk", "name"]]
    store: Pick[Store, "pk", "name"] | None
    # Set whenever the store is
    snapshot: THomeLocationSnapshot | None


@template
class ProductLocatorManagePlanograms(NamedTuple):
    stores: list[Pick[Store, "pk", "name"]]
    plano_type_choices: list[Planogram.TPlanoType]
    default_plano_name: str


@template
class ProductLocatorScanAudit(NamedTuple):
    previous_audits: list[
        Pick[ProductScanAudit, "pk", "product_type", "datetime_created", "products_in_stock.upc"]
    ]


class TPlanogramUpdate(NamedTuple):
    pk: int
    label: str
    status: TPlanogramUpdateStatus
    old_plano: TOldPlanoSnapshot
    new_plano: TNewPlanoSnapshot
    planogram: Pick[Planogram, "pk", "name", "store.pk", "store.name"]


@template
class ProductLocatorPlanogramUpdates(NamedTuple):
    planogram_updates: list[TPlanogramUpdate]
