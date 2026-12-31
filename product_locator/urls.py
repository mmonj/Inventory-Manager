from django.urls import path

from .api import views as api_views
from .views import ajax as ajax_views
from .views import ssr as ssr_views

app_name = "product_locator"

pages = [
    path("", ssr_views.index, name="index"),
    path("scanner/", ssr_views.scanner, name="scanner"),
    path("manage_planograms/", ssr_views.manage_planograms, name="manage_planograms"),
    path("scan_audit/", ssr_views.scan_audit, name="scan_audit"),
    path("planogram_updates/", ssr_views.planogram_updates, name="planogram_updates"),
]

ajax = [
    # `path:` so a typed UPC holding a "/" still reaches the view and gets its invalid-UPC 400,
    # instead of missing the route and reading as an unknown UPC
    path(
        "ajax/get_product_location/<int:store_id>/<path:upc>/",
        ajax_views.get_product_location,
        name="get_product_location",
    ),
    path(
        "ajax/get_home_location_snapshot/<int:store_id>/",
        ajax_views.get_home_location_snapshot,
        name="get_home_location_snapshot",
    ),
    path(
        "ajax/get_product_locations_by_name/<int:store_id>/",
        ajax_views.get_product_locations_by_name,
        name="get_product_locations_by_name",
    ),
    path(
        "ajax/add_new_product_location/<int:store_id>/<int:planogram_id>/",
        ajax_views.add_new_product_location,
        name="add_new_product_location",
    ),
    path(
        "ajax/carry_over_home_locations/<int:store_id>/<int:older_product_id>/",
        ajax_views.carry_over_home_locations,
        name="carry_over_home_locations",
    ),
    path(
        "ajax/add_upc_to_scan_audit/<int:scan_audit_id>/",
        ajax_views.add_upc_to_scan_audit,
        name="add_upc_to_scan_audit",
    ),
    path(
        "ajax/create_new_scan_audit/",
        ajax_views.create_new_scan_audit,
        name="create_new_scan_audit",
    ),
    path(
        "ajax/get_planograms_by_store/<int:store_id>/",
        ajax_views.get_planograms_by_store,
        name="get_planograms_by_store",
    ),
    path(
        "ajax/get_planogram_products/<int:planogram_id>/",
        ajax_views.get_planogram_products,
        name="get_planogram_products",
    ),
    path(
        "ajax/delete_planogram/<int:planogram_id>/",
        ajax_views.delete_planogram,
        name="delete_planogram",
    ),
    path(
        "ajax/clear_planogram/<int:planogram_id>/",
        ajax_views.clear_planogram,
        name="clear_planogram",
    ),
    path(
        "ajax/apply_planogram_update/<int:planogram_update_id>/",
        ajax_views.apply_planogram_update,
        name="apply_planogram_update",
    ),
    path(
        "ajax/edit_planogram/<int:planogram_id>/",
        ajax_views.edit_planogram,
        name="edit_planogram",
    ),
    path(
        "ajax/create_planogram/<int:store_id>/",
        ajax_views.create_planogram,
        name="create_planogram",
    ),
    path(
        "ajax/get_same_name_carryover_preview/",
        ajax_views.get_same_name_carryover_preview,
        name="get_same_name_carryover_preview",
    ),
    path(
        "ajax/apply_same_name_carryover/",
        ajax_views.apply_same_name_carryover,
        name="apply_same_name_carryover",
    ),
]

api = [
    path(
        "api/get_planogram_locations/",
        api_views.get_planogram_locations,
        name="get_planogram_locations",
    ),
    path(
        "api/get_products_from_latest_scan_audit/",
        api_views.get_products_from_latest_scan_audit,
        name="get_products_from_latest_scan_audit",
    ),
]

urlpatterns = pages + ajax + api
