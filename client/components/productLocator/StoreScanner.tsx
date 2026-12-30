import React, { useEffect, useState, useSyncExternalStore } from "react";

import Alert from "react-bootstrap/Alert";
import Badge from "react-bootstrap/Badge";
import Button from "react-bootstrap/Button";
import Card from "react-bootstrap/Card";

import { Context, templates } from "@reactivated";

import {
  faCheckCircle,
  faExclamationTriangle,
  faPlusCircle,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";

import { BarcodeScanner } from "@client/components/BarcodeScanner";
import { ProductLocatorModal } from "@client/components/productLocator/ProductLocatorModal";
import { SnapshotStatus } from "@client/components/productLocator/SnapshotStatus";
import { LocationItem } from "@client/components/productLocator/productLocatorIndex";
import { fetchJsonOrThrow } from "@client/util/commonUtil";
import { splitHomeLocations } from "@client/util/productLocator/planogramUtil";
import { createProductLocatorApi } from "@client/util/productLocator/productLocatorApi";
import {
  TAssignableProductLookup,
  THomeLocationSnapshot,
  TStoreProduct,
  createProductLookup,
  isAssignableLookup,
} from "@client/util/productLocator/productLookup";
import { toast } from "@client/util/toast";

interface Props {
  store: NonNullable<templates.ProductLocatorScanner["store"]>;
  openingSnapshot: THomeLocationSnapshot;
}

interface IAssignmentForm {
  lookup: TAssignableProductLookup;
  planograms: THomeLocationSnapshot["planograms"];
}

function scanErrorCallback(errorMessage: string) {
  console.log("Error occurred on scan. Message:", errorMessage);
}

export function StoreScanner({ store, openingSnapshot }: Props) {
  const djangoContext = React.useContext(Context);
  // Add Location keeps what it was opened with, so a snapshot refresh can't change it under the rep
  const [assignmentForm, setAssignmentForm] = useState<IAssignmentForm | null>(null);

  // Created once, since picking a store reloads the page and BarcodeScanner keeps its first callback
  const [productLookupStore] = useState(() => {
    const productLocatorApi = createProductLocatorApi(djangoContext.csrf_token);
    return createProductLookup(openingSnapshot, async () => {
      const reply = await fetchJsonOrThrow(productLocatorApi.getHomeLocationSnapshot(store.pk));
      return reply.snapshot;
    });
  });
  const { lookup, takenAtMs, planograms, isRefreshing, refreshErrorMessages } =
    useSyncExternalStore(
      productLookupStore.subscribe,
      productLookupStore.getState,
      productLookupStore.getState
    );
  const product = lookup.status === "found" ? lookup.product : null;
  const { currentHomeLocations, outdatedHomeLocations } = splitHomeLocations(
    product?.home_locations ?? []
  );

  const isAssignmentFormOpen = assignmentForm !== null;

  // The camera keeps scanning behind Add Location, and any Carryover opened from it, so scans are
  // paused for as long as it's mounted. The cleanup resumes them however it closes.
  useEffect(() => {
    if (!isAssignmentFormOpen) return;

    productLookupStore.pauseScans();
    return productLookupStore.resumeScans;
  }, [isAssignmentFormOpen, productLookupStore]);

  function scanSuccessCallback(decodedText: string): Promise<void> {
    console.log("Scanned code:", decodedText);
    productLookupStore.submitScan(decodedText);
    return Promise.resolve();
  }

  function handleAddSuccess(savedProduct: TStoreProduct): void {
    setAssignmentForm(null);
    toast.success("Location added.");
    productLookupStore.recordSavedProduct(savedProduct);
  }

  function handleCarryoverSuccess(savedProduct: TStoreProduct): void {
    setAssignmentForm(null);
    productLookupStore.recordSavedProduct(savedProduct);
  }

  return (
    <>
      <section id="scanner-container" className="mw-rem-60 mx-auto">
        <Card className="shadow-sm border-0 mb-4">
          <Card.Header className="bg-primary text-white py-3">
            <h5 className="card-title text-dark text-center mb-0 fw-bold">
              <FontAwesomeIcon icon={faCheckCircle} className="me-2" />
              {store.name}
            </h5>
          </Card.Header>
          <Card.Body className="p-4">
            <SnapshotStatus
              takenAtMs={takenAtMs}
              isRefreshing={isRefreshing}
              refreshErrorMessages={refreshErrorMessages}
              onRefresh={() => void productLookupStore.refreshSnapshot()}
            />
            <BarcodeScanner {...{ scanSuccessCallback, scanErrorCallback }} />
          </Card.Body>
        </Card>

        {(lookup.status === "not-found" || lookup.status === "invalid") && (
          <Alert variant="danger" className="shadow-sm border-0">
            <div className="d-flex align-items-center">
              <FontAwesomeIcon icon={faExclamationTriangle} className="me-2 fs-4" />
              <div>{lookup.errorMessage}</div>
            </div>
          </Alert>
        )}

        {product && currentHomeLocations.length > 0 && (
          <Card className="shadow-sm border-0 mb-4">
            <Card.Header className="bg-success text-white py-3">
              <h6 className="mb-0 fw-bold">
                <FontAwesomeIcon icon={faCheckCircle} className="me-2" />
                Current Locations
              </h6>
            </Card.Header>
            <Card.Body className="p-3">
              <div className="mb-3 pb-2 border-bottom">
                <strong>Product:</strong> {product.name}
              </div>
              <div className="list-group list-group-flush">
                {currentHomeLocations.map((location) => (
                  <LocationItem key={location.pk} location={location} />
                ))}
              </div>
            </Card.Body>
          </Card>
        )}

        {product && outdatedHomeLocations.length > 0 && (
          <Card
            className="shadow-sm border-0 border-danger mb-4"
            style={{ borderWidth: "2px !important" }}
          >
            <Card.Header className="bg-danger text-white py-3">
              <h6 className="mb-0 fw-bold">
                <FontAwesomeIcon icon={faExclamationTriangle} className="me-2" />
                Outdated Locations
              </h6>
            </Card.Header>
            <Card.Body className="p-3">
              <div className="mb-3 pb-2 border-bottom">
                <strong>Product:</strong> {product.name}
              </div>
              <div className="list-group list-group-flush">
                {outdatedHomeLocations.map((location) => (
                  <LocationItem key={location.pk} location={location} locationType="outdated" />
                ))}
              </div>
            </Card.Body>
          </Card>
        )}

        {product?.home_locations.length === 0 && (
          <Alert variant="warning" className="shadow-sm border-0 text-center py-4">
            <FontAwesomeIcon icon={faExclamationTriangle} size="2x" className="mb-3 text-warning" />
            <h5 className="fw-bold mb-2 text-light">No Locations Found for This Store</h5>
            <p className="mb-2">
              <strong>Name:</strong> {product.name}
            </p>
            <p className="mb-0">
              UPC{" "}
              <Badge bg="secondary" className="mx-1">
                {product.upc}
              </Badge>{" "}
              has no locations assigned to this store
            </p>
          </Alert>
        )}

        {isAssignableLookup(lookup) && (
          <div className="my-4 text-center">
            <Button
              variant="primary"
              size="lg"
              className="shadow-sm"
              onClick={() => setAssignmentForm({ lookup, planograms })}
            >
              <FontAwesomeIcon icon={faPlusCircle} className="me-2" />
              Add location for this UPC
            </Button>
          </div>
        )}
      </section>
      {assignmentForm !== null && (
        <ProductLocatorModal
          lookup={assignmentForm.lookup}
          planograms={assignmentForm.planograms}
          storeId={store.pk}
          onHide={() => setAssignmentForm(null)}
          onAddSuccess={handleAddSuccess}
          onCarryoverSuccess={handleCarryoverSuccess}
        />
      )}
    </>
  );
}
