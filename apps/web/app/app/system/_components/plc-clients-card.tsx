import type { PlcClient } from "@loker/core";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  approvePlcClientAction,
  rejectPlcClientAction,
  revokePlcClientAction,
} from "@/lib/actions/plc-client-actions";
import { formatDateTime } from "@/lib/labels";
import { ActionButton } from "../../dashboard/_components/action-button";
import { PlcClientsLive } from "./plc-clients-live";

function ClientRows({
  clients,
  children,
}: {
  clients: readonly PlcClient[];
  children: (client: PlcClient) => React.ReactNode;
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>IP address</TableHead>
          <TableHead>Unit ID</TableHead>
          <TableHead>First seen</TableHead>
          <TableHead>Last seen</TableHead>
          <TableHead className="text-right">Attempts</TableHead>
          <TableHead>
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {clients.map((client) => (
          <TableRow key={client.ip}>
            <TableCell>
              <code>{client.ip}</code>
            </TableCell>
            <TableCell>{client.unitId ?? "-"}</TableCell>
            <TableCell>{formatDateTime(client.firstSeen)}</TableCell>
            <TableCell>{formatDateTime(client.lastSeen)}</TableCell>
            <TableCell className="text-right">{client.attempts}</TableCell>
            <TableCell>
              <div className="flex flex-wrap justify-end gap-2">
                {children(client)}
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function Group({
  title,
  empty,
  clients,
  children,
}: {
  title: string;
  empty: string;
  clients: readonly PlcClient[];
  children: (client: PlcClient) => React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium">{title}</h3>
      {clients.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ClientRows clients={clients}>{children}</ClientRows>
      )}
    </div>
  );
}

export function PlcClientsCard({ clients }: { clients: readonly PlcClient[] }) {
  const pending = clients.filter((c) => c.status === "pending");
  const approved = clients.filter((c) => c.status === "approved");
  const rejected = clients.filter((c) => c.status === "rejected");

  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
      <PlcClientsLive />
      <div className="space-y-1">
        <h2 className="font-display text-lg font-semibold">
          PLC connection requests
        </h2>
        <p className="text-sm text-muted-foreground">
          Modbus TCP has no login, so the client IP address is the only control.
          Requests from IPs that are not approved get no reply.
        </p>
      </div>
      <Group
        title="Pending approval"
        empty="No requests. A PLC client that tries to connect shows up here within a few seconds."
        clients={pending}
      >
        {(client) => (
          <>
            <ActionButton
              action={approvePlcClientAction}
              label="Approve"
              variant="default"
              fields={{ ip: client.ip }}
              confirm={{
                title: `Approve ${client.ip}?`,
                description:
                  "The system will answer this client and accept door states from it. Make sure this address really is the locker PLC.",
                confirmLabel: "Approve",
                tone: "default",
              }}
            />
            <ActionButton
              action={rejectPlcClientAction}
              label="Reject"
              fields={{ ip: client.ip }}
            />
          </>
        )}
      </Group>
      <Group
        title="Approved"
        empty="No approved client yet. Until then the PLC cannot connect."
        clients={approved}
      >
        {(client) => (
          <ActionButton
            action={revokePlcClientAction}
            label="Revoke"
            fields={{ ip: client.ip }}
            confirm={{
              title: `Revoke ${client.ip}?`,
              description:
                "This client is cut off on its next request. If it is the locker PLC, doors cannot be opened from a phone until it is approved again.",
              confirmLabel: "Revoke",
            }}
          />
        )}
      </Group>
      {rejected.length > 0 ? (
        <details className="space-y-2">
          <summary className="cursor-pointer text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
            Rejected ({rejected.length})
          </summary>
          <div className="pt-2">
            <ClientRows clients={rejected}>
              {(client) => (
                <ActionButton
                  action={approvePlcClientAction}
                  label="Approve"
                  fields={{ ip: client.ip }}
                  confirm={{
                    title: `Approve ${client.ip}?`,
                    description:
                      "This address was rejected or revoked before. Approve it only if you are sure it is the locker PLC.",
                    confirmLabel: "Approve",
                    tone: "default",
                  }}
                />
              )}
            </ClientRows>
          </div>
        </details>
      ) : null}
    </section>
  );
}
