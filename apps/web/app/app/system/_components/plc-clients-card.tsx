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
          <TableHead>Alamat IP</TableHead>
          <TableHead>Unit ID</TableHead>
          <TableHead>Pertama terlihat</TableHead>
          <TableHead>Terakhir terlihat</TableHead>
          <TableHead className="text-right">Percobaan</TableHead>
          <TableHead>
            <span className="sr-only">Aksi</span>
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
          Permintaan koneksi PLC
        </h2>
        <p className="text-sm text-muted-foreground">
          Modbus TCP tidak punya login, jadi satu-satunya kontrol adalah alamat
          IP client. Gateway tidak menjawab IP yang belum disetujui.
        </p>
      </div>
      <Group
        title="Menunggu persetujuan"
        empty="Tidak ada permintaan. Client PLC yang mencoba terhubung muncul di sini dalam beberapa detik."
        clients={pending}
      >
        {(client) => (
          <>
            <ActionButton
              action={approvePlcClientAction}
              label="Setujui"
              variant="default"
              fields={{ ip: client.ip }}
              confirm={{
                title: `Setujui ${client.ip}?`,
                description:
                  "Gateway akan menjawab client ini dan menerima status pintu darinya. Pastikan alamat ini memang PLC loker.",
                confirmLabel: "Setujui",
                tone: "default",
              }}
            />
            <ActionButton
              action={rejectPlcClientAction}
              label="Tolak"
              fields={{ ip: client.ip }}
            />
          </>
        )}
      </Group>
      <Group
        title="Diizinkan"
        empty="Belum ada client yang disetujui. Selama itu PLC tidak terhubung."
        clients={approved}
      >
        {(client) => (
          <ActionButton
            action={revokePlcClientAction}
            label="Cabut"
            fields={{ ip: client.ip }}
            confirm={{
              title: `Cabut izin ${client.ip}?`,
              description:
                "Koneksi client ini diputus pada permintaan berikutnya. Kalau itu PLC loker, pintu tidak bisa dibuka dari HP sampai disetujui lagi.",
              confirmLabel: "Cabut izin",
            }}
          />
        )}
      </Group>
      {rejected.length > 0 ? (
        <details className="space-y-2">
          <summary className="cursor-pointer text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
            Ditolak ({rejected.length})
          </summary>
          <div className="pt-2">
            <ClientRows clients={rejected}>
              {(client) => (
                <ActionButton
                  action={approvePlcClientAction}
                  label="Setujui"
                  fields={{ ip: client.ip }}
                  confirm={{
                    title: `Setujui ${client.ip}?`,
                    description:
                      "Alamat ini sebelumnya ditolak atau dicabut. Setujui hanya kalau kamu yakin itu PLC loker.",
                    confirmLabel: "Setujui",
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
