import logging
from typing import Any, cast

from django.core.exceptions import ValidationError
from django.db.models import Count, Exists, OuterRef, Prefetch
from django.http import HttpResponse
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import NotFound as DrfNotFound
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request as DrfRequest

from server.utils.common import error_json_response, validate_structure

from .. import home_locations, planogram_import, planogram_updates, same_name_carryover
from ..models import HomeLocation, Planogram, PlanogramUpdate, Product, ProductScanAudit, Store
from . import interfaces_response
from .home_location_snapshot import take_home_location_snapshot
from .interfaces_request import (
    IAddNewProductLocationRequest,
    IAddUpcToScanAuditRequest,
    IApplySameNameCarryoverRequest,
    ICarryOverHomeLocationsRequest,
    ICreateNewScanAuditRequest,
    ICreatePlanogramRequest,
    IEditPlanogramRequest,
    IGetProductLocationsByNameRequest,
    IGetSameNameCarryoverPreviewRequest,
)
from .permissions import IsSuperuser

logger = logging.getLogger("main_logger")


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def get_product_location(request: DrfRequest, store_id: int, upc: str) -> HttpResponse:
    store = Store.objects.filter(pk=store_id).first()
    if store is None:
        return error_json_response([f"Store with ID {store_id} not found"], status=404)

    try:
        Product(upc=upc).clean()
    except ValidationError as ex:
        return error_json_response(ex.messages, status=400)

    product = home_locations.get_products_with_home_locations_at(store).filter(upc=upc).first()
    if product is None:
        return error_json_response([f"Product with UPC {upc} not found"], status=404)

    return interfaces_response.IProductLocations(product).render(request)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def get_home_location_snapshot(request: DrfRequest, store_id: int) -> HttpResponse:
    store = Store.objects.filter(pk=store_id).first()
    if store is None:
        return error_json_response([f"Store with ID {store_id} not found"], status=404)

    return interfaces_response.IHomeLocationSnapshot(
        snapshot=take_home_location_snapshot(store)
    ).render(request)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def get_product_locations_by_name(request: DrfRequest, store_id: int) -> HttpResponse:
    request_data = validate_structure(request.GET, IGetProductLocationsByNameRequest)

    store = Store.objects.filter(pk=store_id).first()
    if store is None:
        return error_json_response([f"Store with ID {store_id} not found"], status=404)

    product_name = request_data.product_name.strip()
    if product_name == "":
        return error_json_response(["Enter a product name to search for."], status=400)

    # Only the planograms a carryover can join, so the search never offers one it would refuse
    products = (
        Product.objects.filter(name__icontains=product_name)
        .order_by("name")
        .prefetch_related(
            Prefetch(
                "home_locations",
                queryset=HomeLocation.objects.filter(
                    planogram__in=Planogram.objects.current_at(store)
                ),
            )
        )
    )

    return interfaces_response.MatchingProducts(
        [p for p in products if p.home_locations.all()]
    ).render(request)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def add_new_product_location(request: DrfRequest, store_id: int, planogram_id: int) -> HttpResponse:
    request_data = validate_structure(request.data, IAddNewProductLocationRequest)

    store = Store.objects.filter(pk=store_id).first()
    if store is None:
        return error_json_response([f"Store with ID {store_id} not found"], status=404)

    planogram = Planogram.objects.filter(pk=planogram_id).first()
    if planogram is None:
        return error_json_response([f"Planogram with ID {planogram_id} not found"], status=404)

    assign_result = home_locations.assign_home_location(
        request_data.upc,
        request_data.product_name,
        request_data.location,
        planogram,
        store,
    )
    if not assign_result.ok:
        return error_json_response(assign_result.err, status=400)

    saved_product = home_locations.get_products_with_home_locations_at(store).get(
        upc=request_data.upc
    )

    return interfaces_response.ISavedProduct(product=saved_product).render(request)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def carry_over_home_locations(
    request: DrfRequest, store_id: int, older_product_id: int
) -> HttpResponse:
    request_data = validate_structure(request.data, ICarryOverHomeLocationsRequest)

    store = Store.objects.filter(pk=store_id).first()
    if store is None:
        return error_json_response([f"Store with ID {store_id} not found"], status=404)

    older_product = Product.objects.filter(pk=older_product_id).first()
    if older_product is None:
        return error_json_response([f"Product with ID {older_product_id} not found"], status=404)

    carryover_result = home_locations.carry_over_home_locations(
        request_data.upc, older_product, request_data.planogram_ids, store
    )
    if not carryover_result.ok:
        return error_json_response(carryover_result.err, status=400)

    saved_product = home_locations.get_products_with_home_locations_at(store).get(
        pk=carryover_result.value.pk
    )

    return interfaces_response.ISavedProduct(product=saved_product).render(request)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def add_upc_to_scan_audit(request: DrfRequest, scan_audit_id: int) -> HttpResponse:
    request_data = validate_structure(request.data, IAddUpcToScanAuditRequest)

    scan_audit = ProductScanAudit.objects.filter(pk=scan_audit_id).first()
    if scan_audit is None:
        return error_json_response([f"Scan Audit ID '{scan_audit_id}' not found"], status=404)

    product_result = home_locations.find_or_create_product(request_data.upc)
    if not product_result.ok:
        return error_json_response(product_result.err, status=400)

    scan_audit.products_in_stock.add(product_result.value)

    return interfaces_response.IProductLocatorProduct(product=product_result.value).render(request)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def create_new_scan_audit(request: DrfRequest) -> HttpResponse:
    request_data = validate_structure(request.data, ICreateNewScanAuditRequest)
    scan_audit = ProductScanAudit.objects.create(
        product_type=request_data.product_type.strip() or None
    )

    return interfaces_response.IScanAuditCreation(scan_audit=scan_audit).render(request)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def get_planograms_by_store(request: DrfRequest, store_id: int) -> HttpResponse:
    planograms = (
        Planogram.objects.filter(store__pk=store_id)
        .annotate(
            product_count=Count("locations__products", distinct=True),
            has_pending_update=Exists(
                PlanogramUpdate.objects.filter(
                    planogram=OuterRef("pk"), status=PlanogramUpdate.Status.PENDING
                )
            ),
        )
        .order_by("-date_start")
    )

    return interfaces_response.IPlanogramsByStore(
        planograms=[
            interfaces_response.TStorePlanogram(
                planogram=planogram,
                product_count=planogram.product_count,
                has_pending_update=planogram.has_pending_update,
            )
            for planogram in planograms
        ]
    ).render(request)


@api_view(["GET"])
@permission_classes([IsSuperuser])
def get_planogram_products(request: DrfRequest, planogram_id: int) -> HttpResponse:
    planogram = Planogram.objects.filter(pk=planogram_id).first()

    if planogram is None:
        return error_json_response([f"Planogram with ID {planogram_id} not found"], status=404)

    placements = home_locations.get_planogram_placements(planogram)

    return interfaces_response.IPlanogramProducts(
        rows=[
            interfaces_response.TPlanogramProductRow(
                location_name=placement.location_name, product=placement.product
            )
            for placement in placements
        ],
        num_products=len({placement.product.pk for placement in placements}),
        num_locations=len({placement.location_name for placement in placements}),
    ).render(request)


@api_view(["DELETE"])
@permission_classes([IsSuperuser])
def delete_planogram(request: DrfRequest, planogram_id: int) -> HttpResponse:
    planogram = Planogram.objects.filter(pk=planogram_id).first()

    if planogram is None:
        raise DrfNotFound(f"Planogram with ID {planogram_id} not found")

    planogram.delete()

    return interfaces_response.ISuccess(success=True).render(request)


@api_view(["POST"])
@permission_classes([IsSuperuser])
def clear_planogram(request: DrfRequest, planogram_id: int) -> HttpResponse:
    planogram = Planogram.objects.filter(pk=planogram_id).first()

    if planogram is None:
        return error_json_response([f"Planogram with ID {planogram_id} not found"], status=404)

    clear_result = home_locations.clear_planogram(planogram)
    if not clear_result.ok:
        return error_json_response(clear_result.err, status=400)

    return interfaces_response.IPlanogramCleared(num_products_removed=clear_result.value).render(
        request
    )


@api_view(["POST"])
@permission_classes([IsSuperuser])
def apply_planogram_update(request: DrfRequest, planogram_update_id: int) -> HttpResponse:
    planogram_update = PlanogramUpdate.objects.filter(pk=planogram_update_id).first()

    if planogram_update is None:
        return error_json_response(
            [f"PlanogramUpdate with ID {planogram_update_id} not found"], status=404
        )

    apply_result = planogram_updates.apply_planogram_update(planogram_update)
    if not apply_result.ok:
        return error_json_response(apply_result.err, status=400)

    return interfaces_response.IPlanogramUpdateApplied(
        planogram_update=apply_result.value.planogram_update,
        num_locations_removed=apply_result.value.num_locations_removed,
        num_locations_added=apply_result.value.num_locations_added,
    ).render(request)


@api_view(["POST"])
@permission_classes([IsSuperuser])
def edit_planogram(request: DrfRequest, planogram_id: int) -> HttpResponse:
    request_data = validate_structure(request.data, IEditPlanogramRequest)

    planogram = Planogram.objects.select_related("store").filter(pk=planogram_id).first()
    if planogram is None:
        return error_json_response([f"Planogram with ID {planogram_id} not found"], status=404)

    planogram.name = request_data.name.strip()
    planogram.plano_type = request_data.plano_type
    # full_clean parses the raw string into a date
    planogram.date_end = cast("Any", request_data.date_end or None)

    import_result = planogram_import.import_planogram(
        planogram,
        request_data.planogram_text_dump,
        reset_label=request_data.label if request_data.is_reset_planogram else None,
    )
    if not import_result.ok:
        return error_json_response(import_result.err, status=400)

    return interfaces_response.IPlanogramEdited(
        planogram=planogram,
        num_products=import_result.value.num_products,
        planogram_update=import_result.value.planogram_update,
    ).render(request)


@api_view(["POST"])
@permission_classes([IsSuperuser])
def create_planogram(request: DrfRequest, store_id: int) -> HttpResponse:
    request_data = validate_structure(request.data, ICreatePlanogramRequest)

    store = Store.objects.filter(pk=store_id).first()
    if store is None:
        return error_json_response([f"Store with ID {store_id} not found"], status=404)

    planogram_kwargs: dict[str, Any] = {
        "name": request_data.name.strip(),
        "plano_type": request_data.plano_type,
        "store": store,
    }
    if request_data.horizontal_section_thresholds is not None:
        planogram_kwargs["horizontal_section_thresholds"] = (
            request_data.horizontal_section_thresholds
        )

    planogram = Planogram(**planogram_kwargs)
    import_result = planogram_import.import_planogram(planogram, request_data.planogram_text_dump)
    if not import_result.ok:
        return error_json_response(import_result.err, status=400)

    logger.info("Created planogram '%s' for store '%s'", planogram.name, store.name)

    return interfaces_response.IPlanogramCreated(
        planogram=planogram, num_products=import_result.value.num_products
    ).render(request)


@api_view(["GET"])
@permission_classes([IsSuperuser])
def get_same_name_carryover_preview(request: DrfRequest) -> HttpResponse:
    request_data = validate_structure(request.GET, IGetSameNameCarryoverPreviewRequest)

    date_result = same_name_carryover.parse_created_since(request_data.created_since)
    if not date_result.ok:
        return error_json_response(date_result.err, status=400)

    planogram_ids_with_pending_update = set(
        PlanogramUpdate.objects.filter(status=PlanogramUpdate.Status.PENDING).values_list(
            "planogram_id", flat=True
        )
    )

    return interfaces_response.ISameNameCarryoverPreview(
        groups=[
            interfaces_response.TCarryoverPreviewGroup(
                name=group.name,
                members=[
                    interfaces_response.TCarryoverPreviewMember(
                        product=member.product,
                        gains=[
                            interfaces_response.TCarryoverGain(
                                home_location=home_location,
                                has_pending_update=home_location.planogram_id
                                in planogram_ids_with_pending_update,
                            )
                            for home_location in member.gained_home_locations
                        ],
                    )
                    for member in group.members
                ],
            )
            for group in same_name_carryover.find_carryover_groups(date_result.value)
        ]
    ).render(request)


@api_view(["POST"])
@permission_classes([IsSuperuser])
def apply_same_name_carryover(request: DrfRequest) -> HttpResponse:
    request_data = validate_structure(request.data, IApplySameNameCarryoverRequest)

    date_result = same_name_carryover.parse_created_since(request_data.created_since)
    if not date_result.ok:
        return error_json_response(date_result.err, status=400)

    apply_result = same_name_carryover.apply_same_name_carryover(
        date_result.value,
        [
            frozenset(
                same_name_carryover.TGainedPlacement(
                    product_id=member.product_id, home_location_id=home_location_id
                )
                for member in group.members
                for home_location_id in member.home_location_ids
            )
            for group in request_data.groups
        ],
    )
    if not apply_result.ok:
        return error_json_response(apply_result.err, status=400)

    return interfaces_response.ISameNameCarryoverApplied(
        num_products_changed=apply_result.value.num_products_changed,
        num_home_locations_gained=apply_result.value.num_home_locations_gained,
    ).render(request)
