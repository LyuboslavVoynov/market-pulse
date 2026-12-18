"use client";

import { useQuery } from "@tanstack/react-query";
import { useId, useState, type FormEvent } from "react";
import { requestJson } from "./controls";
import { Empty, formatNumber, Panel } from "./desk-panels";

export interface HoldingsFilingOption {
  manager: string;
  cik: string;
  accession: string;
  reportDate: string | null;
  filedAt: string;
}

interface Holding {
  issuer: string;
  cusip: string;
  valueUsd: number;
  sharesOrPrincipal: number;
  amountType: "SH" | "PRN";
  option: "PUT" | "CALL" | null;
}

interface HoldingsResponse {
  state: "ok" | "partial" | "unconfigured" | "unavailable";
  data: Holding[];
  message?: string;
  total?: number;
}

const pageSize = 25;
const filingKey = ({ cik, accession }: HoldingsFilingOption) =>
  cik + ":" + accession;

export function SecHoldingsPanel({
  filings,
}: {
  filings: readonly HoldingsFilingOption[];
}) {
  const filingId = useId();
  const [selectedKey, setSelectedKey] = useState("");
  const [requested, setRequested] = useState<HoldingsFilingOption | null>(null);
  const [visibleCount, setVisibleCount] = useState(pageSize);
  const selected =
    filings.find((filing) => filingKey(filing) === selectedKey) ?? filings[0];
  const holdings = useQuery({
    queryKey: ["sec-holdings", requested?.cik, requested?.accession],
    enabled: Boolean(requested),
    queryFn: ({ signal }) => {
      if (!requested) throw new Error("Choose a recent holdings filing.");
      const parameters = new URLSearchParams({
        cik: requested.cik,
        accession: requested.accession,
      });
      return requestJson<HoldingsResponse>(
        `/api/positioning/holdings?${parameters}`,
        { signal },
      );
    },
    retry: false,
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  });

  function load(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    setVisibleCount(pageSize);
    if (requested && filingKey(requested) === filingKey(selected))
      void holdings.refetch();
    else setRequested(selected);
  }

  const rows = holdings.data?.data ?? [];
  const visible = rows.slice(0, visibleCount);
  const total = holdings.data?.total ?? rows.length;
  const source =
    requested &&
    /^\d{1,10}$/.test(requested.cik) &&
    /^\d{10}-\d{2}-\d{6}$/.test(requested.accession)
      ? `https://www.sec.gov/Archives/edgar/data/${requested.cik}/${requested.accession.replace(/-/g, "")}/${requested.accession}.txt`
      : null;
  const message =
    holdings.data?.message ??
    (holdings.data?.state === "partial"
      ? "EDGAR returned partial holdings for this filing."
      : holdings.data?.state === "unconfigured"
        ? "Configure SEC_USER_AGENT to load holdings from EDGAR."
        : undefined);

  return (
    <Panel title="Institutional holdings" meta="SEC EDGAR · Form 13F">
      {!selected ? (
        <Empty>
          No recent eligible holdings filings are available. Check EDGAR
          configuration and coverage.
        </Empty>
      ) : (
        <div className="panel-body">
          <form className="fields" onSubmit={load}>
            <label htmlFor={filingId}>
              Holdings filing
              <select
                id={filingId}
                value={filingKey(selected)}
                onChange={(event) => setSelectedKey(event.target.value)}
              >
                {filings.map((filing) => (
                  <option key={filingKey(filing)} value={filingKey(filing)}>
                    {filing.manager} · {filing.reportDate ?? filing.filedAt}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="button button-primary"
              type="submit"
              disabled={holdings.isFetching}
            >
              {holdings.isFetching ? "Loading holdings…" : "View holdings"}
            </button>
          </form>
          <p className="description">
            Form 13F is a delayed, partial snapshot of reported holdings.
          </p>
        </div>
      )}
      {requested && (
        <div className="panel-body">
          <p>
            <strong>{requested.manager}</strong>
          </p>
          <p className="description">
            Period end{" "}
            {requested.reportDate ? (
              <time dateTime={requested.reportDate}>
                {requested.reportDate}
              </time>
            ) : (
              "unavailable"
            )}
            {" · Filed "}
            <time dateTime={requested.filedAt}>{requested.filedAt}</time>
            {source && (
              <>
                {" "}
                ·{" "}
                <a href={source} target="_blank" rel="noreferrer">
                  SEC filing
                </a>
              </>
            )}
          </p>
          {holdings.isPending && (
            <p role="status">Loading reported positions…</p>
          )}
          {holdings.isError && (
            <p className="down" role="alert">
              {holdings.error.message}
            </p>
          )}
          {message && (
            <p className="description" role="status">
              {message}
            </p>
          )}
          {holdings.isSuccess && !rows.length && !message && (
            <p className="description">No supported positions were returned.</p>
          )}
        </div>
      )}
      {visible.length > 0 && (
        <>
          <div
            className="table-scroll"
            aria-label="Reported SEC holdings"
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  <th scope="col">Issuer</th>
                  <th scope="col">CUSIP</th>
                  <th scope="col">Type</th>
                  <th scope="col" className="numeric">
                    Shares or principal
                  </th>
                  <th scope="col" className="numeric">
                    Reported value (USD)
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((row, index) => (
                  <tr
                    key={`${row.cusip}:${row.amountType}:${row.option ?? ""}:${index}`}
                  >
                    <th scope="row">{row.issuer}</th>
                    <td>{row.cusip}</td>
                    <td>
                      {row.option ??
                        (row.amountType === "PRN" ? "Principal" : "Shares")}
                    </td>
                    <td className="numeric">
                      {formatNumber(row.sharesOrPrincipal, 0)}
                    </td>
                    <td className="numeric">{formatNumber(row.valueUsd, 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="panel-body">
            <p className="description">
              Showing {formatNumber(visible.length)} of {formatNumber(total)}{" "}
              reported lines.
            </p>
            {visible.length < rows.length && (
              <button
                type="button"
                className="button"
                onClick={() => setVisibleCount((count) => count + pageSize)}
              >
                Show more
              </button>
            )}
            {total > rows.length &&
              visible.length === rows.length &&
              source && (
                <p className="description">
                  The preview caps results.{" "}
                  <a href={source} target="_blank" rel="noreferrer">
                    View the complete SEC filing
                  </a>
                  .
                </p>
              )}
          </div>
        </>
      )}
    </Panel>
  );
}
