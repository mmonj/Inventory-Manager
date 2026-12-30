import React from "react";

import Card from "react-bootstrap/Card";

import { templates } from "@reactivated";

import { Layout } from "@client/components/Layout";
import { FieldRepStoreSelector } from "@client/components/StoreSelector";
import { NavigationBar } from "@client/components/productLocator/NavigationBar";
import { StoreScanner } from "@client/components/productLocator/StoreScanner";

import "@client/scss/stock_tracker/scanner.scss";
import "@client/scss/product_locator/location-item.scss";

function handleStoreSubmission(storePk: string): void {
  const newUrl = new URL(window.location.href);
  newUrl.searchParams.set("store-id", storePk);
  window.location.href = newUrl.href;
}

export function Template({ stores, store, snapshot }: templates.ProductLocatorScanner) {
  return (
    <Layout title="Product Locator" navbar={<NavigationBar />}>
      <div className="min-vh-100 py-4">
        <section id="store-select-container" className="mw-rem-60 mx-auto px-3">
          {store !== null && snapshot !== null ? (
            <StoreScanner store={store} openingSnapshot={snapshot} />
          ) : (
            <Card className="shadow-sm border-0">
              <Card.Body className="p-4">
                <div className="text-center mb-4">
                  <h2 className="fw-bold text-primary mb-2">Product Locator</h2>
                  <p className="text-muted">Select a store to scan and locate products</p>
                </div>
                <FieldRepStoreSelector
                  stores={stores}
                  propType="stores"
                  handleStoreSubmission={handleStoreSubmission}
                />
              </Card.Body>
            </Card>
          )}
        </section>
      </div>
    </Layout>
  );
}
