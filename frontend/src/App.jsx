import { useEffect, useMemo, useState } from "react";
import {
  Activity, ArrowDownToLine, ArrowRight, BadgeCheck, Bell, Check, CheckCircle2,
  ChevronDown, CircleHelp, Clock3, CloudUpload, FileBadge, FileCheck2, FilePlus2,
  FileText, Gauge, LayoutDashboard, LoaderCircle, Menu, Plus, RefreshCw,
  Search, Settings, ShieldCheck, Sparkles, Trash2, Users, X, Zap
} from "lucide-react";
import {
  checkHealth, createJob, fetchCertificateBlob, getJob, getJobCertificates,
  normalizeBase
} from "./api";
import { downloadSampleCsv, parseRecipientsCsv } from "./csv";
import { formatDate, readStoredJobs, removeStoredJob, saveStoredJob, statusLabel, updateStoredJob } from "./utils";

const initialRecipient = () => ({ name: "", email: "" });
const TERMINAL_STATUSES = ["COMPLETED", "COMPLETED_WITH_ERRORS", "FAILED"];
const MAX_RECIPIENTS = 5000;

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function App() {
  const [page, setPage] = useState("Dashboard");
  const [mobileNav, setMobileNav] = useState(false);
  const [jobs, setJobs] = useState(readStoredJobs);
  const [currentJobId, setCurrentJobId] = useState(readStoredJobs()[0]?.id || "");
  const [currentJob, setCurrentJob] = useState(null);
  const [certificates, setCertificates] = useState([]);
  const [apiBase, setApiBase] = useState(() => localStorage.getItem("certify_api_url") || import.meta.env.VITE_API_URL || "http://localhost:8000");
  const [apiStatus, setApiStatus] = useState("unknown");
  const [notice, setNotice] = useState(null);
  const [loading, setLoading] = useState(false);
  const [eventName, setEventName] = useState("");
  const [certificateTitle, setCertificateTitle] = useState("Certificate of Completion");
  const [recipients, setRecipients] = useState([initialRecipient()]);
  const [search, setSearch] = useState("");

  const base = normalizeBase(apiBase);
  const completedTotal = jobs.reduce((sum, job) => sum + (job.completed_count || 0), 0);
  const recipientTotal = jobs.reduce((sum, job) => sum + (job.total_count || 0), 0);
  const activeJobs = jobs.filter((job) => ["PENDING", "PROCESSING"].includes(job.status)).length;

  function flash(message, type = "success") {
    setNotice({ message, type });
    window.setTimeout(() => setNotice(null), 4500);
  }

  function navigate(nextPage) {
    setPage(nextPage);
    setMobileNav(false);
  }

  async function refreshJob(jobId = currentJobId, quiet = false) {
    if (!jobId) return null;
    try {
      const [job, rows] = await Promise.all([
        getJob(base, jobId),
        getJobCertificates(base, jobId)
      ]);
      setCurrentJob(job);
      setCertificates(Array.isArray(rows) ? rows : []);
      setJobs(updateStoredJob(job));
      setApiStatus("connected");
      return job;
    } catch (error) {
      setApiStatus("error");
      if (error.status === 404) {
        setJobs(removeStoredJob(jobId));
        setCurrentJob(null);
        setCertificates([]);
        setCurrentJobId("");
        if (!quiet) flash("That batch no longer exists on the server.", "error");
        return null;
      }
      if (!quiet) flash(error.message, "error");
      return null;
    }
  }

  useEffect(() => {
    if (!currentJobId) return undefined;
    let cancelled = false;
    let timer;

    async function tick() {
      const job = await refreshJob(currentJobId, true);
      if (cancelled) return;
      // Poll quickly while work is in flight; back off when the API is unreachable.
      const delay = job ? (TERMINAL_STATUSES.includes(job.status) ? null : 2500) : 5000;
      if (delay !== null) timer = window.setTimeout(tick, delay);
    }

    tick();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // refreshJob reads the current API base; changing it restarts polling.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentJobId, base]);

  useEffect(() => {
    let cancelled = false;
    checkHealth(base)
      .then(() => { if (!cancelled) setApiStatus("connected"); })
      .catch(() => { if (!cancelled) setApiStatus("error"); });
    return () => { cancelled = true; };
  }, [base]);

  async function testConnection() {
    setApiStatus("checking");
    try {
      await checkHealth(base);
      setApiStatus("connected");
      flash("Backend connection successful.");
    } catch (error) {
      setApiStatus("error");
      flash(error.message, "error");
    }
  }

  function saveApiUrl() {
    localStorage.setItem("certify_api_url", apiBase.trim());
    flash("API URL saved in this browser.");
    testConnection();
  }

  function updateRecipient(index, key, value) {
    setRecipients((items) => items.map((item, i) => i === index ? { ...item, [key]: value } : item));
  }

  function addRecipient() {
    setRecipients((items) => [...items, initialRecipient()]);
  }

  function removeRecipient(index) {
    setRecipients((items) => items.length === 1 ? items : items.filter((_, i) => i !== index));
  }

  async function importCsv(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const imported = parseRecipientsCsv(text);
      setRecipients(imported);
      flash(`${imported.length} participants imported.`);
    } catch (error) {
      flash(error.message, "error");
    }
  }

  async function submitJob(event) {
    event.preventDefault();
    const cleanRecipients = recipients
      .map((item) => ({ name: item.name.trim(), email: item.email.trim() }))
      .filter((item) => item.name || item.email);

    if (cleanRecipients.length === 0 || cleanRecipients.some((item) => !item.name || !item.email)) {
      flash("Enter both a name and email address for every participant.", "error");
      return;
    }
    if (cleanRecipients.length > MAX_RECIPIENTS) {
      flash(`A batch can contain at most ${MAX_RECIPIENTS.toLocaleString()} participants.`, "error");
      return;
    }
    if (!eventName.trim()) {
      flash("Enter an event or workshop name.", "error");
      return;
    }

    setLoading(true);
    try {
      const job = await createJob(base, {
        event_name: eventName.trim(),
        certificate_title: certificateTitle.trim() || "Certificate of Completion",
        recipients: cleanRecipients
      });
      setCurrentJob(job);
      setCurrentJobId(job.id);
      setCertificates([]);
      setJobs(saveStoredJob(job));
      setPage("Dashboard");
      flash("Your certificate generation job has been submitted.");
      setEventName("");
      setCertificateTitle("Certificate of Completion");
      setRecipients([initialRecipient()]);
    } catch (error) {
      flash(error.message, "error");
    } finally {
      setLoading(false);
    }
  }

  const filteredJobs = useMemo(() => jobs.filter((job) => {
    const query = search.toLowerCase();
    return `${job.event_name || ""} ${job.id || ""} ${job.status || ""}`.toLowerCase().includes(query);
  }), [jobs, search]);

  function openJob(job) {
    setCurrentJobId(job.id);
    setCurrentJob(job);
    navigate("Dashboard");
  }

  async function downloadOne(certificateId) {
    try {
      const blob = await fetchCertificateBlob(base, certificateId);
      triggerBlobDownload(blob, `certificate-${certificateId}.pdf`);
      return true;
    } catch (error) {
      flash(error.message, "error");
      return false;
    }
  }

  async function downloadAllReady() {
    const ready = certificates.filter((item) => item.status === "SUCCESS" && item.download_url);
    if (!ready.length) {
      flash("No completed certificates are available yet.", "error");
      return;
    }
    flash(`Downloading ${ready.length} certificate${ready.length === 1 ? "" : "s"}...`);
    for (const item of ready) {
      const ok = await downloadOne(item.id);
      if (!ok) break;
      await new Promise((resolve) => window.setTimeout(resolve, 300));
    }
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileNav ? "sidebar-open" : ""}`}>
        <div className="brand">
          <div className="brand-mark"><FileBadge size={22} /></div>
          <div><strong>certify<span>.</span></strong><small>WORKSPACE</small></div>
          <button className="icon-button close-nav" onClick={() => setMobileNav(false)} aria-label="Close menu"><X size={18}/></button>
        </div>

        <div className="workspace-switch">
          <div className="workspace-avatar">M</div>
          <div className="workspace-copy"><strong>My workspace</strong><span>Personal account</span></div>
          <ChevronDown size={15}/>
        </div>

        <div className="nav-label">WORKSPACE</div>
        <nav className="nav-list">
          <NavItem icon={LayoutDashboard} label="Dashboard" active={page === "Dashboard"} onClick={() => navigate("Dashboard")} />
          <NavItem icon={FilePlus2} label="Create certificates" active={page === "Create certificates"} onClick={() => navigate("Create certificates")} />
          <NavItem icon={Clock3} label="Generation history" active={page === "Generation history"} onClick={() => navigate("Generation history")} />
          <NavItem icon={FileBadge} label="Templates" active={page === "Templates"} onClick={() => navigate("Templates")} />
        </nav>

        <div className="nav-label nav-label-spaced">PREFERENCES</div>
        <nav className="nav-list">
          <NavItem icon={Settings} label="Settings" active={page === "Settings"} onClick={() => navigate("Settings")} />
          <a className="nav-item" href="https://github.com/Manivardhan000/bulk-certificate-generator" target="_blank" rel="noreferrer">
            <CircleHelp size={18}/><span>Project repository</span><ArrowRight className="nav-trailing" size={14}/>
          </a>
        </nav>

        <div className="sidebar-bottom">
          <div className="upgrade-card">
            <div className="upgrade-icon"><Sparkles size={17}/></div>
            <strong>Make every moment count</strong>
            <p>Create beautiful certificates for every achievement.</p>
            <button onClick={() => navigate("Create certificates")}>Create a batch <ArrowRight size={14}/></button>
          </div>
          <div className="profile-row">
            <div className="profile-avatar">MV</div>
            <div><strong>Mani Vardhan</strong><span>Workspace owner</span></div>
            <button className="icon-button" onClick={() => navigate("Settings")} aria-label="Settings"><Settings size={17}/></button>
          </div>
        </div>
      </aside>

      {mobileNav && <button className="nav-backdrop" onClick={() => setMobileNav(false)} aria-label="Close navigation"/>}

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-button mobile-menu" onClick={() => setMobileNav(true)} aria-label="Open menu"><Menu size={20}/></button>
            <div className="breadcrumb">Workspace <span>/</span> <strong>{page}</strong></div>
          </div>
          <div className="topbar-actions">
            <div className={`connection-pill ${apiStatus}`}><span className="connection-dot"/>{apiStatus === "connected" ? "API connected" : apiStatus === "checking" ? "Checking API" : apiStatus === "error" ? "API offline" : "API not checked"}</div>
            <button className="icon-button notification-button" aria-label="Notifications"><Bell size={18}/><i/></button>
            <div className="top-avatar">MV</div>
          </div>
        </header>

        <div className="page-content">
          {page === "Dashboard" && <Dashboard
            jobs={jobs} currentJob={currentJob} certificates={certificates}
            completedTotal={completedTotal} recipientTotal={recipientTotal} activeJobs={activeJobs}
            onCreate={() => navigate("Create certificates")} onRefresh={() => refreshJob(currentJobId)}
            onOpenJob={openJob} onDownload={downloadAllReady} onDownloadOne={downloadOne} onHistory={() => navigate("Generation history")} base={base}
          />}
          {page === "Create certificates" && <CreatePage
            eventName={eventName} setEventName={setEventName}
            certificateTitle={certificateTitle} setCertificateTitle={setCertificateTitle}
            recipients={recipients} updateRecipient={updateRecipient}
            addRecipient={addRecipient} removeRecipient={removeRecipient}
            importCsv={importCsv} onSubmit={submitJob} loading={loading}
          />}
          {page === "Generation history" && <HistoryPage jobs={filteredJobs} search={search} setSearch={setSearch} onOpenJob={openJob}/>}
          {page === "Templates" && <TemplatesPage onCreate={() => navigate("Create certificates")}/>}
          {page === "Settings" && <SettingsPage apiBase={apiBase} setApiBase={setApiBase} onSave={saveApiUrl} onTest={testConnection} apiStatus={apiStatus}/>}
        </div>
      </main>

      {notice && <div className={`toast ${notice.type}`}><span>{notice.type === "success" ? <CheckCircle2 size={18}/> : <X size={18}/>}</span>{notice.message}<button onClick={() => setNotice(null)} aria-label="Dismiss"><X size={15}/></button></div>}
    </div>
  );
}

function NavItem({ icon: Icon, label, active, onClick }) {
  return <button className={`nav-item ${active ? "active" : ""}`} onClick={onClick}><Icon size={18}/><span>{label}</span>{active && <i/>}</button>;
}

function PageHeading({ eyebrow, title, description, action }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{action}</div>;
}

function Dashboard({ jobs, currentJob, certificates, completedTotal, recipientTotal, activeJobs, onCreate, onRefresh, onOpenJob, onDownload, onDownloadOne, onHistory }) {
  const progress = currentJob?.progress || 0;
  const readyCount = certificates.filter((item) => item.status === "SUCCESS").length;
  return <>
    <PageHeading eyebrow="OVERVIEW" title="Good to see you, Mani 👋" description="Here's what's happening with your certificates today."
      action={<button className="primary-button" onClick={onCreate}><Plus size={17}/> Create certificates</button>}/>
    <div className="welcome-banner">
      <div className="welcome-content"><div className="banner-tag"><Sparkles size={13}/> YOUR CERTIFICATE WORKSPACE</div><h2>Celebrate achievements.<br/><span>At any scale.</span></h2><p>Generate, track and deliver certificates to every participant — all from one place.</p><button className="banner-button" onClick={onCreate}>Start a new batch <ArrowRight size={16}/></button></div>
      <div className="banner-art"><div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="certificate-illustration"><div className="cert-top"><span>✦</span><small>RECOGNITION</small></div><div className="cert-line short"/><div className="cert-title">Certificate<br/>of Achievement</div><div className="cert-line"/><div className="cert-name">Your Participant</div><div className="cert-seal">✦</div></div><div className="floating-chip chip-one"><CheckCircle2 size={15}/> Ready to share</div><div className="floating-chip chip-two"><Zap size={15}/> Batch processing</div></div>
    </div>

    <div className="section-heading"><div><h2>Workspace overview</h2><p>Your certificate generation at a glance</p></div><span className="period-label"><Activity size={14}/> All time · This browser</span></div>
    <div className="stats-grid">
      <StatCard icon={FileText} label="Total batches" value={jobs.length} detail="Jobs saved in this browser" tone="blue"/>
      <StatCard icon={Users} label="Recipients processed" value={recipientTotal.toLocaleString()} detail="Across saved batches" tone="purple"/>
      <StatCard icon={BadgeCheck} label="Certificates ready" value={completedTotal.toLocaleString()} detail="Successfully generated" tone="green"/>
      <StatCard icon={Gauge} label="Active batches" value={activeJobs} detail="Pending or processing" tone="orange"/>
    </div>

    <div className="dashboard-grid">
      <section className="panel current-panel">
        <div className="panel-heading"><div><h3>Generation monitor</h3><p>Live status of your selected batch</p></div><button className="subtle-icon-button" onClick={onRefresh} title="Refresh status"><RefreshCw size={16}/></button></div>
        {currentJob ? <div className="monitor-content">
          <div className="monitor-title-row"><div className="event-icon"><FileBadge size={21}/></div><div className="monitor-title"><strong>{currentJob.event_name}</strong><span>Job ID: {currentJob.id}</span></div><StatusPill status={currentJob.status}/></div>
          <div className="progress-label"><span>Overall progress</span><strong>{Math.round(progress)}%</strong></div>
          <div className="progress-track"><div className="progress-fill" style={{ width: `${Math.max(0, Math.min(100, progress))}%` }}/></div>
          <div className="monitor-metrics"><Metric label="Total recipients" value={currentJob.total_count}/><Metric label="Completed" value={currentJob.completed_count} green/><Metric label="Failed" value={currentJob.failed_count} red/></div>
          <div className="monitor-footer"><span><Clock3 size={14}/> Updated automatically</span><button className="text-button" onClick={() => onOpenJob(currentJob)}>View results <ArrowRight size={14}/></button></div>
          {certificates.length > 0 && <div className="certificate-result-list">
            <div className="result-list-heading"><strong>Participant results</strong><button className="text-button" onClick={onDownload}><ArrowDownToLine size={14}/> Download ready PDFs</button></div>
            {certificates.slice(0, 4).map((item) => <RecipientResult key={item.id} item={item} onDownload={onDownloadOne}/>)}
            {certificates.length > 4 && <div className="more-results">+ {certificates.length - 4} more participants</div>}
          </div>}
        </div> : <EmptyState icon={Activity} title="No batch selected" text="Create your first certificate batch to see live progress here." action={onCreate}/>}
      </section>

      <section className="panel recent-panel">
        <div className="panel-heading"><div><h3>Recent batches</h3><p>Your latest generation activity</p></div><button className="text-button" onClick={onHistory}>View all <ArrowRight size={14}/></button></div>
        {jobs.length ? <div className="recent-list">{jobs.slice(0, 6).map((job) => <button className="recent-item" key={job.id} onClick={() => onOpenJob(job)}><div className="recent-file"><FileText size={18}/></div><div className="recent-copy"><strong>{job.event_name}</strong><span>{job.total_count || 0} participants · {formatDate(job.created_at)}</span></div><StatusPill status={job.status}/></button>)}</div> : <EmptyState icon={FileText} title="Nothing here yet" text="Your generated batches will appear here." action={onCreate}/>}
      </section>
    </div>
    <div className="tip-strip"><div className="tip-icon"><ShieldCheck size={19}/></div><div><strong>Your data, your workspace</strong><p>Batch history is stored in this browser. Your certificates are generated and served by your connected API.</p></div></div>
  </>;
}

function StatCard({ icon: Icon, label, value, detail, tone }) {
  return <div className="stat-card"><div className={`stat-icon ${tone}`}><Icon size={19}/></div><div className="stat-label">{label}</div><div className="stat-value">{value}</div><div className="stat-detail">{detail}</div></div>;
}

function Metric({ label, value, green, red }) {
  return <div className="metric"><span>{label}</span><strong className={green ? "metric-green" : red ? "metric-red" : ""}>{value ?? 0}</strong></div>;
}

function StatusPill({ status }) {
  const value = String(status || "UNKNOWN").toLowerCase();
  return <span className={`status-pill ${value}`}><i/>{statusLabel(status)}</span>;
}

function RecipientResult({ item, onDownload }) {
  const canDownload = item.status === "SUCCESS" && item.download_url;
  const failed = item.status === "FAILED" && item.error_message;
  return (
    <div className="recipient-result">
      <div className="recipient-avatar">{(item.name || "?").slice(0, 1).toUpperCase()}</div>
      <div className="recipient-copy">
        <strong>{item.name}</strong>
        <span className={failed ? "recipient-error" : ""} title={failed ? item.error_message : undefined}>
          {failed ? item.error_message : item.email}
        </span>
      </div>
      <StatusPill status={item.status}/>
      {canDownload && <button type="button" className="recipient-download" onClick={() => onDownload(item.id)} aria-label={`Download certificate for ${item.name}`} title="Download PDF"><ArrowDownToLine size={14}/></button>}
    </div>
  );
}

function EmptyState({ icon: Icon, title, text, action }) {
  return <div className="empty-state"><div className="empty-icon"><Icon size={22}/></div><strong>{title}</strong><p>{text}</p>{action && <button className="text-button" onClick={action}>Get started <ArrowRight size={14}/></button>}</div>;
}

function CreatePage({ eventName, setEventName, certificateTitle, setCertificateTitle, recipients, updateRecipient, addRecipient, removeRecipient, importCsv, onSubmit, loading }) {
  return <>
    <PageHeading eyebrow="NEW GENERATION" title="Create certificates" description="Set up a batch and generate personalised certificates for your participants." action={<div className="step-indicator"><span>01</span> Batch details <i/> <span>02</span> Participants</div>}/>
    <form className="create-layout" onSubmit={onSubmit}>
      <div className="create-main">
        <section className="panel form-panel">
          <div className="form-section-heading"><div className="number-badge">01</div><div><h3>Batch information</h3><p>Tell us a little about this certificate batch.</p></div></div>
          <div className="field-grid">
            <label className="field full-field"><span>Event or workshop name <b>*</b></span><input value={eventName} onChange={(e) => setEventName(e.target.value)} placeholder="e.g. Aero Python Workshop" required minLength={2} maxLength={200}/><small>This name helps you identify the batch later.</small></label>
            <label className="field full-field"><span>Certificate title</span><input value={certificateTitle} onChange={(e) => setCertificateTitle(e.target.value)} placeholder="Certificate of Completion" minLength={2} maxLength={200}/><small>This title appears on the generated certificate.</small></label>
          </div>
        </section>

        <section className="panel form-panel participants-panel">
          <div className="form-section-heading"><div className="number-badge">02</div><div><h3>Participants</h3><p>Add recipients manually or import a CSV file.</p></div><span className="participant-count">{recipients.length} added</span></div>
          <div className="import-box"><div className="import-icon"><CloudUpload size={22}/></div><div className="import-copy"><strong>Import participants from CSV</strong><span>Upload a .csv file with name and email columns.</span></div><label className="outline-button upload-button">Browse CSV<input type="file" accept=".csv,text/csv" onChange={(e) => { importCsv(e.target.files?.[0]); e.target.value = ""; }}/></label><button type="button" className="csv-sample" onClick={downloadSampleCsv}>Download sample</button></div>
          <div className="participants-table-wrap">
            <div className="participants-table-head"><span>PARTICIPANT NAME</span><span>EMAIL ADDRESS</span><span/></div>
            {recipients.map((recipient, index) => <div className="participant-row" key={index}>
              <div className="row-number">{String(index + 1).padStart(2, "0")}</div>
              <input aria-label={`Participant ${index + 1} name`} value={recipient.name} onChange={(e) => updateRecipient(index, "name", e.target.value)} placeholder="Full name" minLength={2}/>
              <input aria-label={`Participant ${index + 1} email`} type="email" value={recipient.email} onChange={(e) => updateRecipient(index, "email", e.target.value)} placeholder="name@example.com"/>
              <button type="button" className="remove-row" onClick={() => removeRecipient(index)} disabled={recipients.length === 1} aria-label="Remove participant"><Trash2 size={16}/></button>
            </div>)}
          </div>
          <button type="button" className="add-participant" onClick={addRecipient}><Plus size={16}/> Add another participant</button>
          <div className="limit-note"><ShieldCheck size={15}/> Your backend accepts up to 5,000 recipients per batch.</div>
        </section>
      </div>

      <aside className="create-aside">
        <div className="panel summary-panel"><h3>Batch summary</h3><p>Review before generating.</p><div className="summary-line"><span>Event name</span><strong>{eventName || "Not set"}</strong></div><div className="summary-line"><span>Certificate title</span><strong>{certificateTitle || "Default title"}</strong></div><div className="summary-line"><span>Participants</span><strong>{recipients.filter((r) => r.name.trim() || r.email.trim()).length}</strong></div><div className="summary-divider"/><div className="summary-total"><span>Total certificates</span><strong>{recipients.filter((r) => r.name.trim() || r.email.trim()).length}</strong></div><button className="primary-button generate-button" type="submit" disabled={loading}>{loading ? <><LoaderCircle className="spin" size={17}/> Submitting...</> : <><Sparkles size={17}/> Generate certificates</>}</button><div className="secure-note"><ShieldCheck size={14}/> Processed securely by your API</div></div>
        <div className="aside-help"><div className="help-icon"><Zap size={17}/></div><strong>Good to know</strong><p>Each participant is processed independently. If one certificate fails, the remaining participants can still be processed.</p></div>
      </aside>
    </form>
  </>;
}

function HistoryPage({ jobs, search, setSearch, onOpenJob }) {
  return <>
    <PageHeading eyebrow="ACTIVITY" title="Generation history" description="Review batches you've created from this browser." action={<span className="history-count">{jobs.length} batches shown</span>}/>
    <section className="panel history-panel">
      <div className="history-toolbar"><div className="search-field"><Search size={17}/><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search batches or job IDs..."/></div><span className="local-label"><Activity size={14}/> Local browser history</span></div>
      {jobs.length ? <div className="history-table-wrap"><table className="history-table"><thead><tr><th>BATCH NAME</th><th>JOB ID</th><th>RECIPIENTS</th><th>STATUS</th><th>CREATED</th><th/></tr></thead><tbody>{jobs.map((job) => <tr key={job.id}><td><div className="table-event"><div className="table-file"><FileText size={17}/></div><strong>{job.event_name}</strong></div></td><td><code>{job.id}</code></td><td>{job.total_count ?? "—"}</td><td><StatusPill status={job.status}/></td><td>{formatDate(job.created_at)}</td><td><button className="row-open" onClick={() => onOpenJob(job)}>Open <ArrowRight size={14}/></button></td></tr>)}</tbody></table></div> : <EmptyState icon={FileText} title="No matching batches" text="Create a batch or try a different search."/>}
    </section>
  </>;
}

function TemplatesPage({ onCreate }) {
  return <>
    <PageHeading eyebrow="DESIGN LIBRARY" title="Certificate templates" description="A preview of the certificate style currently used by your backend." action={<button className="primary-button" onClick={onCreate}><Plus size={17}/> Create certificates</button>}/>
    <div className="template-grid">
      <div className="panel template-card"><div className="template-preview"><div className="template-paper"><div className="template-stars">✦ &nbsp; ✦ &nbsp; ✦</div><small>CERTIFICATE OF</small><h2>Achievement</h2><div className="template-rule"/><p>This certificate is proudly presented to</p><h3>Participant Name</h3><p>for successful participation in</p><strong>Event or Workshop</strong><div className="template-signatures"><span>________________<small>DATE</small></span><span>________________<small>ORGANIZER</small></span></div><div className="template-medal">✦</div></div></div><div className="template-card-footer"><div><strong>Classic certificate</strong><span>Default backend template · PDF</span></div><span className="template-active"><Check size={13}/> Active</span></div></div>
      <div className="template-info"><div className="template-info-icon"><FileBadge size={22}/></div><h3>Template management</h3><p>Your current backend generates PDFs using its predefined certificate template. This page is a visual preview only; template editing and selection are not currently exposed by the API.</p><button className="outline-button" onClick={onCreate}>Generate with current template <ArrowRight size={15}/></button></div>
    </div>
  </>;
}

function SettingsPage({ apiBase, setApiBase, onSave, onTest, apiStatus }) {
  return <>
    <PageHeading eyebrow="PREFERENCES" title="Settings" description="Configure the connection between this dashboard and your FastAPI backend."/>
    <div className="settings-layout">
      <section className="panel settings-panel"><div className="settings-section-title"><div className="settings-icon"><Activity size={19}/></div><div><h3>API connection</h3><p>Set the public or local URL of your FastAPI service.</p></div></div><label className="field"><span>Backend API base URL</span><input value={apiBase} onChange={(e) => setApiBase(e.target.value)} placeholder="https://your-api.example.com"/><small>Do not add a trailing slash. Example: http://localhost:8000</small></label><div className="settings-actions"><button className="outline-button" onClick={onTest}><RefreshCw size={15}/> Test connection</button><button className="primary-button" onClick={onSave}>Save API URL <Check size={16}/></button></div><div className={`connection-detail ${apiStatus}`}><span className="connection-dot"/>{apiStatus === "connected" ? "Backend is reachable." : apiStatus === "checking" ? "Checking backend health..." : apiStatus === "error" ? "Backend could not be reached. Check the URL and CORS settings." : "Connection has not been checked yet."}</div></section>
      <section className="panel settings-panel"><div className="settings-section-title"><div className="settings-icon purple"><ShieldCheck size={19}/></div><div><h3>Data & privacy</h3><p>Understand where your information is stored.</p></div></div><div className="privacy-row"><strong>Batch history</strong><span>Saved in this browser's local storage</span></div><div className="privacy-row"><strong>Participant records</strong><span>Managed by your FastAPI backend and database</span></div><div className="privacy-row"><strong>Generated PDF files</strong><span>Served from your backend storage directory</span></div><div className="settings-warning"><ShieldCheck size={16}/><span>Do not put database passwords or private API keys in frontend environment variables. Anything prefixed with VITE_ is visible in the browser.</span></div></section>
    </div>
  </>;
}

export default App;
