import { interfaces, reverse } from "@reactivated";

import { ApiPromise } from "@client/types";
import { fetchByReactivated } from "@client/util/commonUtil";

/**
 * The Product Locator's AJAX requests, one function per endpoint. Each function owns its URL,
 * method, request type and response type, and returns the unparsed response for `useFetch` or
 * `fetchJsonOrThrow`.
 */
export function createProductLocatorApi(csrfToken: string) {
  return {
    lookUpProduct(storeId: number, upc: string): ApiPromise<interfaces.IProductLocations> {
      // reverse() doesn't encode its args, and a scanned code could hold URL special characters
      const lookupUrl = reverse("product_locator:get_product_location", {
        store_id: storeId,
        upc: encodeURIComponent(upc),
      });

      return fetchByReactivated<interfaces.IProductLocations>(lookupUrl, csrfToken, "GET");
    },

    getHomeLocationSnapshot(
      storeId: number,
      signal: AbortSignal
    ): ApiPromise<interfaces.IHomeLocationSnapshot> {
      return fetchByReactivated<interfaces.IHomeLocationSnapshot>(
        reverse("product_locator:get_home_location_snapshot", { store_id: storeId }),
        csrfToken,
        "GET",
        undefined,
        undefined,
        signal
      );
    },

    searchProductsByName(
      storeId: number,
      query: interfaces.IGetProductLocationsByNameRequest
    ): ApiPromise<interfaces.MatchingProducts> {
      // The name goes in the query string since reverse() doesn't encode, and a path segment can't
      // hold a "/" even when encoded
      const searchParams = new URLSearchParams({ product_name: query.product_name });
      const searchUrl = reverse("product_locator:get_product_locations_by_name", {
        store_id: storeId,
      });

      return fetchByReactivated<interfaces.MatchingProducts>(
        `${searchUrl}?${searchParams.toString()}`,
        csrfToken,
        "GET"
      );
    },

    assignHomeLocation(
      storeId: number,
      planogramId: number,
      body: interfaces.IAddNewProductLocationRequest
    ): ApiPromise<interfaces.ISavedProduct> {
      return fetchByReactivated<interfaces.ISavedProduct, interfaces.IAddNewProductLocationRequest>(
        reverse("product_locator:add_new_product_location", {
          store_id: storeId,
          planogram_id: planogramId,
        }),
        csrfToken,
        "POST",
        body
      );
    },

    carryOverHomeLocations(
      storeId: number,
      olderProductId: number,
      body: interfaces.ICarryOverHomeLocationsRequest
    ): ApiPromise<interfaces.ISavedProduct> {
      return fetchByReactivated<
        interfaces.ISavedProduct,
        interfaces.ICarryOverHomeLocationsRequest
      >(
        reverse("product_locator:carry_over_home_locations", {
          store_id: storeId,
          older_product_id: olderProductId,
        }),
        csrfToken,
        "POST",
        body
      );
    },

    createScanAudit(
      body: interfaces.ICreateNewScanAuditRequest
    ): ApiPromise<interfaces.IScanAuditCreation> {
      return fetchByReactivated<
        interfaces.IScanAuditCreation,
        interfaces.ICreateNewScanAuditRequest
      >(reverse("product_locator:create_new_scan_audit"), csrfToken, "POST", body);
    },

    addToScanAudit(
      scanAuditId: number,
      body: interfaces.IAddUpcToScanAuditRequest
    ): ApiPromise<interfaces.IProductLocatorProduct> {
      return fetchByReactivated<
        interfaces.IProductLocatorProduct,
        interfaces.IAddUpcToScanAuditRequest
      >(
        reverse("product_locator:add_upc_to_scan_audit", { scan_audit_id: scanAuditId }),
        csrfToken,
        "POST",
        body
      );
    },

    listPlanograms(storeId: number): ApiPromise<interfaces.IPlanogramsByStore> {
      return fetchByReactivated<interfaces.IPlanogramsByStore>(
        reverse("product_locator:get_planograms_by_store", { store_id: storeId }),
        csrfToken,
        "GET"
      );
    },

    getPlanogramProducts(planogramId: number): ApiPromise<interfaces.IPlanogramProducts> {
      return fetchByReactivated<interfaces.IPlanogramProducts>(
        reverse("product_locator:get_planogram_products", { planogram_id: planogramId }),
        csrfToken,
        "GET"
      );
    },

    createPlanogram(
      storeId: number,
      body: interfaces.ICreatePlanogramRequest
    ): ApiPromise<interfaces.IPlanogramCreated> {
      return fetchByReactivated<interfaces.IPlanogramCreated, interfaces.ICreatePlanogramRequest>(
        reverse("product_locator:create_planogram", { store_id: storeId }),
        csrfToken,
        "POST",
        body
      );
    },

    editPlanogram(
      planogramId: number,
      body: interfaces.IEditPlanogramRequest
    ): ApiPromise<interfaces.IPlanogramEdited> {
      return fetchByReactivated<interfaces.IPlanogramEdited, interfaces.IEditPlanogramRequest>(
        reverse("product_locator:edit_planogram", { planogram_id: planogramId }),
        csrfToken,
        "POST",
        body
      );
    },

    clearPlanogram(planogramId: number): ApiPromise<interfaces.IPlanogramCleared> {
      return fetchByReactivated<interfaces.IPlanogramCleared>(
        reverse("product_locator:clear_planogram", { planogram_id: planogramId }),
        csrfToken,
        "POST"
      );
    },

    deletePlanogram(planogramId: number): ApiPromise<interfaces.ISuccess> {
      return fetchByReactivated<interfaces.ISuccess>(
        reverse("product_locator:delete_planogram", { planogram_id: planogramId }),
        csrfToken,
        "DELETE"
      );
    },

    previewSameNameCarryover(
      query: interfaces.IGetSameNameCarryoverPreviewRequest
    ): ApiPromise<interfaces.ISameNameCarryoverPreview> {
      const searchParams = new URLSearchParams({ created_since: query.created_since });

      return fetchByReactivated<interfaces.ISameNameCarryoverPreview>(
        `${reverse("product_locator:get_same_name_carryover_preview")}?${searchParams.toString()}`,
        csrfToken,
        "GET"
      );
    },

    applySameNameCarryover(
      body: interfaces.IApplySameNameCarryoverRequest
    ): ApiPromise<interfaces.ISameNameCarryoverApplied> {
      return fetchByReactivated<
        interfaces.ISameNameCarryoverApplied,
        interfaces.IApplySameNameCarryoverRequest
      >(reverse("product_locator:apply_same_name_carryover"), csrfToken, "POST", body);
    },

    applyPlanogramUpdate(
      planogramUpdateId: number
    ): ApiPromise<interfaces.IPlanogramUpdateApplied> {
      return fetchByReactivated<interfaces.IPlanogramUpdateApplied>(
        reverse("product_locator:apply_planogram_update", {
          planogram_update_id: planogramUpdateId,
        }),
        csrfToken,
        "POST"
      );
    },
  };
}
