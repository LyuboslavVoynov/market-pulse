"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Panel } from "./desk-panels";
import { useDesk } from "./trading-shell";

export async function requestJson<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, options);
  const value = await response.json();
  if (!response.ok) throw new Error(value?.error?.message ?? "The request could not complete.");
  return value as T;
}

const postJson = (path: string, body: unknown) => requestJson(path, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});

export function SettingsPanel() {
  const { theme, setTheme, userMode } = useDesk();
  const queryClient = useQueryClient();
  const lists = useQuery({
    queryKey: ["watchlists"], enabled: userMode === "authenticated",
    queryFn: () => requestJson<{ id: string; name: string; symbols: string[] }[]>("/api/watchlists"),
  });
  const save = useMutation({
    mutationFn: (form: FormData) => postJson("/api/watchlists", {
      name: form.get("name"), symbols: String(form.get("symbols")).split(/[\s,]+/).filter(Boolean),
    }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
        queryClient.invalidateQueries({ queryKey: ["watchlists"] }),
      ]);
    },
  });
  return <div className="panel-stack">
    <Panel title="Appearance"><div className="panel-body">
      <label className="description mr-3" htmlFor="theme">Theme</label>
      <select className="button" id="theme" value={theme} onChange={event => setTheme(event.target.value === "light" ? "light" : "slate")}>
        <option value="slate">Trading Desk slate</option><option value="light">Light</option>
      </select>
    </div></Panel>
    <Panel title="Custom watchlists"><div className="panel-body">
      {userMode === "authenticated" ? <>
        <form className="fields" onSubmit={event => { event.preventDefault(); save.mutate(new FormData(event.currentTarget)); }}>
          <label>Watchlist name<input name="name" maxLength={60} required placeholder="Core markets" /></label>
          <label>Symbols<textarea name="symbols" rows={3} maxLength={300} required placeholder="SPY, QQQ, SMH" /></label>
          <button className="button button-primary" disabled={save.isPending}>Save watchlist</button>
          {save.isSuccess && <p role="status">Watchlist saved. The most recently saved list appears on Overview.</p>}
          {save.isError && <p role="alert" className="down">{save.error.message}</p>}
        </form>
        {lists.isError && <p className="down" role="alert">{lists.error.message}</p>}
        {Boolean(lists.data?.length) && <ul className="signal-list mt-3">{lists.data?.map(list => (
          <li key={list.id}><strong>{list.name}</strong><span>{list.symbols.join(" · ")}</span></li>
        ))}</ul>}
      </> : <p className="description">Connect Supabase and sign in to save a private watchlist.</p>}
    </div></Panel>
    {userMode === "authenticated" && <Panel title="Session"><div className="panel-body"><form action="/auth/sign-out" method="POST">
      <button className="button">Sign out</button>
    </form></div></Panel>}
  </div>;
}

export function AlertRulePanel() {
  const { userMode } = useDesk();
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: (form: FormData) => postJson("/api/alerts/rules", {
      name: form.get("name"), indicator: String(form.get("indicator")).trim().toUpperCase(),
      operator: form.get("operator"), threshold: Number(form.get("threshold")), cooldownMinutes: Number(form.get("cooldown")),
    }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["dashboard", "alerts"] }),
  });
  if (userMode !== "authenticated") return null;
  return <Panel title="New alert rule"><div className="panel-body">
    <form className="fields" onSubmit={event => { event.preventDefault(); save.mutate(new FormData(event.currentTarget)); }}>
      <label>Name<input name="name" required maxLength={120} placeholder="High-yield spread warning" /></label>
      <label>Indicator<input name="indicator" required maxLength={32} placeholder="BAMLH0A0HYM2" /></label>
      <label>Comparison<select name="operator"><option value="gt">Above</option><option value="gte">At or above</option><option value="lt">Below</option><option value="lte">At or below</option></select></label>
      <label>Threshold<input name="threshold" type="number" step="any" required /></label>
      <label>Cooldown (minutes)<input name="cooldown" type="number" defaultValue={60} min={1} max={10080} required /></label>
      <p className="description">Quotes use dollars. Corporate option-adjusted spreads use basis points. Rules run during authorised ingestion.</p>
      <button className="button button-primary" disabled={save.isPending}>Create rule</button>
      {save.isSuccess && <p role="status">Alert rule created.</p>}
      {save.isError && <p role="alert" className="down">{save.error.message}</p>}
    </form>
  </div></Panel>;
}

type UploadResult = { parsed: number; skipped: number; duplicates: number; inserted: number; alreadyStored: number; conflicts: number };
export function CdsImportPanel() {
  const { userMode } = useDesk();
  const [file, setFile] = useState<File | null>(null);
  const queryClient = useQueryClient();
  const upload = useMutation({
    mutationFn: (csv: File) => requestJson<UploadResult>("/api/cds/import", {
      method: "POST", body: csv, headers: { "Content-Type": "text/csv" },
    }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["dashboard", "cds"] }),
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (file) upload.mutate(file);
  }

  return <Panel title="Import DTCC public report"><div className="panel-body">
    {userMode === "authenticated" ? <form className="fields" onSubmit={submit}>
      <label>Credit derivatives CSV (up to 4 MB)<input type="file" accept=".csv,text/csv" onChange={event => setFile(event.target.files?.[0] ?? null)} /></label>
      <button className="button button-primary" disabled={!file || upload.isPending}>Import report</button>
      {upload.isSuccess && <p role="status">{upload.data.inserted} inserted, {upload.data.alreadyStored} already stored, {upload.data.skipped} skipped, {upload.data.duplicates} duplicates in file.</p>}
      {upload.isSuccess && upload.data.conflicts > 0 && <p role="alert" className="emphasized">Existing records were retained for {upload.data.conflicts} conflicting dissemination IDs.</p>}
      {upload.isError && <p role="alert" className="down">{upload.error.message}</p>}
    </form> : <p className="description">Connect Supabase and sign in to import and retain a private report.</p>}
    <p className="description">Extract the CSV from the DTCC archive before uploading it. MarketPulse displays a spread only when the file identifies a valid market spread and its units.</p>
  </div></Panel>;
}
