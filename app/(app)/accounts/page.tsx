import Link from "next/link";
import { Suspense } from "react";
import { AccountIcon } from "@/components/account-icon";
import { LoadingBar } from "@/components/loading-bar";
import { PageHeader } from "@/components/page-header";
import { getUserId } from "@/lib/auth/server";
import { loadBalances } from "@/lib/balances";
import { withUser } from "@/lib/db";
import { cardColor } from "@/lib/account-icons";
import { netWorth } from "@/lib/money";
import { loadSetAsideRows, totalsByAccount } from "@/lib/set-aside";

import { AccountMenu } from "./account-menu";
import { AccountForm } from "./account-form";
import { getMoney } from "@/lib/settings";

export default function AccountsPage() {
  return (
    <>
      <PageHeader title="Accounts" description="Every place your money sits.">
        <AccountForm />
      </PageHeader>
      <Suspense fallback={<LoadingBar />}>
        <AccountsTable />
      </Suspense>
    </>
  );
}

async function AccountsTable() {
  const money = await getMoney();
  const userId = await getUserId();
  const { rows, setAside } = await withUser(userId, async (tx) => ({
    rows: (await loadBalances(tx, userId)).accounts,
    setAside: totalsByAccount((await loadSetAsideRows(tx, userId)).rows),
  }));

  if (rows.length === 0) {
    return (
      <p className="rounded-xl border bg-surface p-6 text-muted-foreground">
        No accounts yet. Add your first account, like your bank, GCash or cash on hand.
      </p>
    );
  }

  const excluded = rows.filter((account) => !account.includeInNetWorth);
  const excludes = excluded.length > 0 && `Excludes ${excluded.length} ${excluded.length === 1 ? "account" : "accounts"}`;
  const sections = [
    { title: "In net worth", list: rows.filter((account) => account.includeInNetWorth) },
    { title: "Not in net worth", list: excluded },
  ].filter(({ list }) => list.length > 0);
  return (
    <>
    <div className="mb-4 rounded-2xl border bg-surface px-4 py-4 md:rounded-xl">
      <div className="text-sm text-muted-foreground">Net worth</div>
      <div className="font-serif text-4xl font-medium tabular-nums">{money(netWorth(rows))}</div>
      {excludes && <div className="text-xs text-muted-foreground md:text-sm">{excludes}</div>}
    </div>
    <div className="grid gap-4">
      {sections.map(({ title, list }) => (
        <section key={title}>
          <h2 className="mb-2 flex justify-between text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            <span>{title} · {list.length}</span>
            <span className="tabular-nums">{money(list.reduce((sum, account) => sum + account.balance, 0))}</span>
          </h2>
          <div className="grid gap-2.5 md:grid-cols-3 md:gap-3">
            {list.map((account) => (
              <div key={account.id} className={`relative flex min-h-28 flex-col justify-between rounded-2xl p-4 text-white shadow-sm ${account.includeInNetWorth ? "" : "opacity-80 saturate-50"}`} style={{ background: cardColor(account.icon) }}>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white/20"><AccountIcon icon={account.icon} name={account.name} /></span>
                    <Link href={`/accounts/${account.id}`} className="truncate text-base font-semibold after:absolute after:inset-0 after:rounded-2xl">{account.name}</Link>
                  </span>
                  <span className="relative z-10"><AccountMenu account={account} /></span>
                </div>
                <div>
                  <div className="font-serif text-3xl font-medium tabular-nums">{money(account.balance)}</div>
                  {setAside.get(account.id) && <div className="text-xs tabular-nums opacity-90">Set aside {money(setAside.get(account.id)!)} · Free to use {money(account.balance - setAside.get(account.id)!)}</div>}
                  {!account.includeInNetWorth && <div className="text-xs opacity-90">Not in net worth</div>}
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
    </>
  );
}
