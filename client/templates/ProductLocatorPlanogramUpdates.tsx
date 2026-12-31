import React, { useContext, useState } from "react";

import { Context, interfaces, templates } from "@reactivated";
import { Accordion, Alert, Badge, Button, Card, ListGroup } from "react-bootstrap";

import { faCircleCheck } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { Layout } from "@client/components/Layout";
import { NavigationBar } from "@client/components/productLocator/NavigationBar";
import { useFetch } from "@client/hooks/useFetch";
import { useLeavePrompt } from "@client/hooks/useLeavePrompt";
import { createProductLocatorApi } from "@client/util/productLocator/productLocatorApi";
import {
  type TChainStep,
  type TPlanogramUpdate,
  buildMovePlan,
} from "@client/util/productLocator/movePlan";

import "@client/scss/product_locator/monospace-text.scss";

function describeStep(step: TChainStep): string {
  switch (step.kind) {
    case "move":
      return `${step.fromLocation} → ${step.toLocation}`;
    case "pullAside":
      return `Pull aside from ${step.location}`;
    case "place":
      return `Place in ${step.location}`;
  }
}

export function Template(props: templates.ProductLocatorPlanogramUpdates) {
  const [planogramUpdates, setPlanogramUpdates] = useState(props.planogram_updates);
  const [selectedUpdatePk, setSelectedUpdatePk] = useState<number | null>(null);
  // The move checklist only helps whoever is physically rearranging the shelf: applying an
  // update replaces the planogram's locations with new_plano server-side regardless of what's
  // checked off, so this state is deliberately not persisted.
  const [completedStepKeys, setCompletedStepKeys] = useState<Set<string>>(new Set());
  const djangoContext = useContext(Context);
  const productLocatorApi = createProductLocatorApi(djangoContext.csrf_token);
  const applyFetcher = useFetch<interfaces.IPlanogramUpdateApplied>();

  useLeavePrompt();

  function toggleStepCompleted(stepKey: string) {
    setCompletedStepKeys((prev) => {
      const next = new Set(prev);
      if (next.has(stepKey)) {
        next.delete(stepKey);
      } else {
        next.add(stepKey);
      }
      return next;
    });
  }

  function handleSelectUpdate(planogramUpdatePk: number) {
    if (planogramUpdatePk === selectedUpdatePk) return;

    if (completedStepKeys.size > 0) {
      const confirmed = window.confirm(
        "Switch to another planogram update?\n\nThe steps you've checked off on this one will be cleared."
      );
      if (!confirmed) return;
    }

    setSelectedUpdatePk(planogramUpdatePk);
    setCompletedStepKeys(new Set());
  }

  const selectedUpdate =
    planogramUpdates.find((planogramUpdate) => planogramUpdate.pk === selectedUpdatePk) ?? null;
  const movePlan = selectedUpdate
    ? buildMovePlan(selectedUpdate.old_plano, selectedUpdate.new_plano)
    : null;

  async function handleApply(planogramUpdate: TPlanogramUpdate) {
    const confirmed = window.confirm(
      `Apply planogram update "${planogramUpdate.label}"?\n\nThis will replace the current locations for planogram "${planogramUpdate.planogram.name}".`
    );
    if (!confirmed) return;

    const [isSuccess] = await applyFetcher.fetchData(() =>
      productLocatorApi.applyPlanogramUpdate(planogramUpdate.pk)
    );

    if (isSuccess) {
      setPlanogramUpdates((prev) =>
        prev.map((prevUpdate) =>
          prevUpdate.pk === planogramUpdate.pk ? { ...prevUpdate, status: "applied" } : prevUpdate
        )
      );
    }
  }

  return (
    <Layout title="Planogram Updates" navbar={<NavigationBar />}>
      <section className="mw-rem-70 mx-auto p-3">
        <h1 className="m-3 text-center">Planogram Updates</h1>

        <Card className="shadow-sm border-0 mb-4">
          <Card.Header className="bg-primary text-white">
            <h5 className="mb-0">Pending &amp; Recent Updates</h5>
          </Card.Header>
          <Card.Body className="p-0">
            {planogramUpdates.length === 0 ? (
              <div className="p-4 text-center text-muted">
                <p className="mb-0">No planogram updates found.</p>
              </div>
            ) : (
              <ListGroup variant="flush">
                {planogramUpdates.map((planogramUpdate) => (
                  <ListGroup.Item
                    key={planogramUpdate.pk}
                    action
                    active={selectedUpdatePk === planogramUpdate.pk}
                    disabled={planogramUpdate.status !== "pending"}
                    className={planogramUpdate.status !== "pending" ? "text-muted bg-light" : ""}
                    onClick={() => handleSelectUpdate(planogramUpdate.pk)}
                  >
                    <div className="d-flex justify-content-between align-items-center">
                      <div>
                        <span className="fw-bold">{planogramUpdate.label}</span>{" "}
                        <small className="text-muted">
                          {planogramUpdate.planogram.store?.name ?? "No Store"} -{" "}
                          {planogramUpdate.planogram.name}
                        </small>
                      </div>
                      {planogramUpdate.status === "applied" && (
                        <Badge bg="secondary">Applied</Badge>
                      )}
                      {planogramUpdate.status === "superseded" && (
                        <Badge bg="light" text="dark">
                          Superseded
                        </Badge>
                      )}
                    </div>
                  </ListGroup.Item>
                ))}
              </ListGroup>
            )}
          </Card.Body>
        </Card>

        {selectedUpdate && (
          <Accordion alwaysOpen defaultActiveKey="selected-update">
            <Accordion.Item eventKey="selected-update" className="shadow-sm">
              <Accordion.Header>
                <span className="fw-bold text-dark">{selectedUpdate.label}</span>
              </Accordion.Header>
              <Accordion.Body className="p-4">
                <div className="d-flex justify-content-end mb-3">
                  {selectedUpdate.status === "pending" && (
                    <Button
                      variant="success"
                      size="sm"
                      disabled={applyFetcher.isLoading}
                      onClick={() => handleApply(selectedUpdate)}
                    >
                      Put new Planogram into effect
                    </Button>
                  )}
                </div>

                {applyFetcher.errorMessages.length > 0 && (
                  <Alert variant="danger">
                    <ul className="mb-0">
                      {applyFetcher.errorMessages.map((error, idx) => (
                        <li key={idx}>{error}</li>
                      ))}
                    </ul>
                  </Alert>
                )}

                {applyFetcher.data?.planogram_update.pk === selectedUpdate.pk ? (
                  <Alert variant="success">
                    Removed {applyFetcher.data.num_locations_removed} previous location
                    {applyFetcher.data.num_locations_removed === 1 ? "" : "s"}. Added{" "}
                    {applyFetcher.data.num_locations_added} new location
                    {applyFetcher.data.num_locations_added === 1 ? "" : "s"}.
                  </Alert>
                ) : (
                  selectedUpdate.status === "applied" && (
                    <Alert variant="secondary">This update has already been applied.</Alert>
                  )
                )}

                {movePlan && movePlan.productsToPull.length > 0 && (
                  <Alert variant="warning" className="mb-4">
                    <strong>The following products at these locations should be pulled</strong> as
                    the new planogram has no place for them:
                    <ul className="mb-0 mt-2 monospace-text">
                      {movePlan.productsToPull.map(({ location, product }) => (
                        <li key={`${location}:${product.upc}`}>
                          <strong>{location}</strong> — {product.name} ({product.upc})
                        </li>
                      ))}
                    </ul>
                  </Alert>
                )}

                {movePlan?.chains.length === 0 && movePlan.productsToPull.length === 0 && (
                  <p className="text-muted mb-0">No cards need moving or pulling.</p>
                )}

                {movePlan?.chains.map(({ route, steps, isCircular, deadEndPulls }, chainIdx) => (
                  <div key={chainIdx} className={chainIdx > 0 ? "mt-4" : ""}>
                    <div className="d-flex align-items-center mb-2">
                      <small className="text-uppercase text-muted fw-bold">
                        Chain {chainIdx + 1}
                      </small>
                      <hr className="flex-grow-1 ms-2" />
                    </div>
                    <p className="text-muted mb-2 monospace-text">{route.join(" → ")}</p>
                    {isCircular && (
                      <p className="text-info fw-semibold mb-2">
                        This chain is circular, so every location in it is full. Pull one card aside
                        to free a location, then place that card last.
                      </p>
                    )}
                    {deadEndPulls.map(({ location, product }) => (
                      <p key={product.upc} className="text-warning fw-semibold mb-2">
                        Pull {product.name} ({product.upc}) from{" "}
                        <span className="monospace-text">{location}</span> first. It no longer
                        belongs there.
                      </p>
                    ))}
                    <ListGroup variant="flush" className="border rounded">
                      {steps.map((step) => {
                        const isCompleted = completedStepKeys.has(step.key);
                        return (
                          <ListGroup.Item
                            key={step.key}
                            action
                            onClick={() => toggleStepCompleted(step.key)}
                            style={{ cursor: "pointer" }}
                            className="d-flex align-items-center justify-content-between gap-2"
                          >
                            <span
                              className={`monospace-text ${isCompleted ? "text-decoration-line-through text-muted" : ""}`}
                            >
                              <strong>{describeStep(step)}</strong> - {step.product.name} (
                              {step.product.upc})
                            </span>
                            <FontAwesomeIcon
                              icon={faCircleCheck}
                              className={isCompleted ? "text-success" : "text-secondary opacity-25"}
                              size="lg"
                            />
                          </ListGroup.Item>
                        );
                      })}
                    </ListGroup>
                  </div>
                ))}
              </Accordion.Body>
            </Accordion.Item>
          </Accordion>
        )}
      </section>
    </Layout>
  );
}
