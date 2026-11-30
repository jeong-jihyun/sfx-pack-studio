// 아직 만들지 않은 화면의 빈 상태
export default function Placeholder({ title, desc, emptyTitle, emptyText, icon, cta, stage, children }) {
  return (
    <div className="stack">
      <section>
        <h1 className="h1">{title}</h1>
        <p className="muted" style={{ margin: "4px 0 0" }}>{desc}</p>
      </section>
      <section className="card empty">
        <div className="empty-icon">{icon}</div>
        <h2 className="h2">{emptyTitle}</h2>
        <p className="muted">{emptyText}</p>
        {cta && <button className="btn btn-primary btn-block" disabled>{cta}</button>}
        <p className="caption" style={{ marginTop: 12 }}>이 화면은 {stage}단계에서 만들어집니다.</p>
      </section>
      {children}
    </div>
  );
}
