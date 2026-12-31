import React, { useContext, useState } from "react";

import { Context, interfaces } from "@reactivated";
import { Alert, Badge, Button, Card, Form, Modal } from "react-bootstrap";

import { faCheckCircle, faLink, faSearch } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { ErrorAlert } from "@client/components/ErrorAlert";
import { LoadingSpinner } from "@client/components/LoadingSpinner";
import { useFetch } from "@client/hooks/useFetch";
import { getErrorMessages } from "@client/util/commonUtil";
import { createProductLocatorApi } from "@client/util/productLocator/productLocatorApi";
import { toast } from "@client/util/toast";

type TPreviewGroup = interfaces.ISameNameCarryoverPreview["groups"][number];

interface Props {
  onHide: () => void;
  applyCarryover: (
    body: interfaces.IApplySameNameCarryoverRequest
  ) => Promise<interfaces.ISameNameCarryoverApplied>;
}

export function SameNameCarryoverModal(props: Props) {
  const djangoContext = useContext(Context);
  const productLocatorApi = createProductLocatorApi(djangoContext.csrf_token);
  const previewFetcher = useFetch<interfaces.ISameNameCarryoverPreview>();

  const [createdSince, setCreatedSince] = useState("");
  const [previewGroups, setPreviewGroups] = useState<TPreviewGroup[] | null>(null);
  const [uncheckedGroupNames, setUncheckedGroupNames] = useState<ReadonlySet<string>>(new Set());

  const [isApplying, setIsApplying] = useState(false);
  // From the last preview or apply, whichever ran later
  const [errorMessages, setErrorMessages] = useState<string[]>([]);

  const isBusy = previewFetcher.isLoading || isApplying;
  const checkedGroups = (previewGroups ?? []).filter(
    (group) => !uncheckedGroupNames.has(group.name)
  );

  function clearPreview() {
    setPreviewGroups(null);
    setUncheckedGroupNames(new Set());
  }

  function handleDateChange(newCreatedSince: string) {
    setCreatedSince(newCreatedSince);
    setErrorMessages([]);
    clearPreview();
  }

  function handleGroupToggle(groupName: string, isChecked: boolean) {
    const newUncheckedGroupNames = new Set(uncheckedGroupNames);
    if (isChecked) {
      newUncheckedGroupNames.delete(groupName);
    } else {
      newUncheckedGroupNames.add(groupName);
    }
    setUncheckedGroupNames(newUncheckedGroupNames);
  }

  function handleHide() {
    if (!isApplying) {
      props.onHide();
    }
  }

  async function handlePreview(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessages([]);
    clearPreview();

    const [isSuccess, preview, previewErrorMessages] = await previewFetcher.fetchData(() =>
      productLocatorApi.previewSameNameCarryover({ created_since: createdSince })
    );

    if (isSuccess) {
      setPreviewGroups(preview.groups);
    } else {
      setErrorMessages(previewErrorMessages);
    }
  }

  async function handleApply() {
    setIsApplying(true);

    try {
      const appliedCarryover = await props.applyCarryover({
        created_since: createdSince,
        groups: checkedGroups.map((group) => ({
          members: group.members.map((member) => ({
            product_id: member.product.pk,
            home_location_ids: member.gains.map((gain) => gain.home_location.pk),
          })),
        })),
      });

      toast.success(
        `Added ${String(appliedCarryover.num_home_locations_gained)} home location(s) across ${String(appliedCarryover.num_products_changed)} product(s).`
      );
      props.onHide();
    } catch (error) {
      // What was shown may be out of date, so it has to be previewed again
      clearPreview();
      setErrorMessages(getErrorMessages(error as Error));
    } finally {
      setIsApplying(false);
    }
  }

  return (
    <Modal show={true} onHide={handleHide} size="lg" centered scrollable>
      <Modal.Header closeButton className="bg-primary text-white">
        <Modal.Title>
          <FontAwesomeIcon icon={faLink} className="me-2" />
          Fix Unmatched Product Associations
        </Modal.Title>
      </Modal.Header>
      <Modal.Body className="p-3">
        <p>
          Finds products that share a name but have different UPCs, and gives each of them every
          home location the others have, in all of their planograms.
        </p>
        <ul className="small text-muted">
          <li>Only products created on or after the date you choose are checked.</li>
          <li>Names match regardless of capitalization and extra spaces.</li>
          <li>
            Products that aren&apos;t in any planogram get added to the planograms of their
            same-name matches.
          </li>
          <li>Covers the current planograms of every store. Outdated planograms are skipped.</li>
          <li>No product is removed from a planogram.</li>
        </ul>

        <form onSubmit={handlePreview} className="mb-3">
          <label htmlFor="carryover-created-since" className="form-label fw-semibold">
            Products created on or after
          </label>
          <div className="d-flex gap-2">
            <input
              type="date"
              id="carryover-created-since"
              className="form-control"
              value={createdSince}
              onChange={(event) => handleDateChange(event.target.value)}
              disabled={isBusy}
              required
            />
            <Button
              type="submit"
              variant="outline-primary"
              className="text-nowrap"
              disabled={isBusy}
            >
              <FontAwesomeIcon icon={faSearch} className="me-2" />
              Preview
            </Button>
          </div>
        </form>

        {previewFetcher.isLoading && <LoadingSpinner isBlockElement={true} />}
        {errorMessages.length > 0 && <ErrorAlert errorMessages={errorMessages} />}

        {previewGroups?.length === 0 && (
          <Alert variant="info" className="mb-0">
            Nothing to fix for products created on or after this date.
          </Alert>
        )}

        {previewGroups?.map((group) => (
          <PreviewGroupCard
            key={group.name}
            group={group}
            isChecked={!uncheckedGroupNames.has(group.name)}
            isDisabled={isBusy}
            onToggle={(isChecked) => handleGroupToggle(group.name, isChecked)}
          />
        ))}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="outline-secondary" onClick={handleHide} disabled={isApplying}>
          Cancel
        </Button>
        <Button
          variant="primary"
          onClick={() => void handleApply()}
          disabled={isBusy || checkedGroups.length === 0}
        >
          <FontAwesomeIcon icon={faCheckCircle} className="me-2" />
          Apply to {checkedGroups.length} product name{checkedGroups.length !== 1 ? "s" : ""}
          {isApplying && <LoadingSpinner isBlockElement={false} spinnerVariant="light" size="sm" />}
        </Button>
      </Modal.Footer>
    </Modal>
  );
}

interface PreviewGroupCardProps {
  group: TPreviewGroup;
  isChecked: boolean;
  isDisabled: boolean;
  onToggle: (isChecked: boolean) => void;
}

function PreviewGroupCard({ group, isChecked, isDisabled, onToggle }: PreviewGroupCardProps) {
  return (
    <Card className="mb-2">
      <Card.Header>
        <Form.Check
          type="checkbox"
          id={`carryover-group-${String(group.members[0].product.pk)}`}
          label={<span className="fw-semibold">{group.name}</span>}
          checked={isChecked}
          disabled={isDisabled}
          onChange={(event) => onToggle(event.target.checked)}
        />
      </Card.Header>
      <Card.Body className="py-2">
        {group.members.map((member) => (
          <div key={member.product.pk} className="py-1">
            <div>UPC {member.product.upc}</div>
            {member.gains.length === 0 ? (
              <small className="text-muted">Already has all of them</small>
            ) : (
              <ul className="mb-0 small">
                {member.gains.map(({ home_location: homeLocation, has_pending_update }) => (
                  <li key={homeLocation.pk}>
                    Gains <strong>{homeLocation.name}</strong> in {homeLocation.planogram.name}
                    {homeLocation.planogram.store !== null &&
                      ` (${homeLocation.planogram.store.name})`}
                    {has_pending_update && (
                      <Badge bg="warning" className="ms-2">
                        Pending update may undo this
                      </Badge>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </Card.Body>
    </Card>
  );
}
