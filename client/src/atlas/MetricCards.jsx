export default function MetricCards({
  label,
  metrics,
  busy = false,
  className = "",
}) {
  return (
    <section
      className={`atlas-metric-cards ${className}`}
      aria-label={label}
      aria-busy={busy}
    >
      <dl>
        {metrics.map(
          ({ label: name, value, detail, icon: Icon, tone = "blue" }) => (
            <div className="atlas-metric-card" data-tone={tone} key={name}>
              <dt>
                {name}
                {Icon && (
                  <Icon
                    size={16}
                    className="atlas-tone-icon"
                    aria-hidden="true"
                  />
                )}
              </dt>
              <dd>
                <strong>{value ?? "—"}</strong>
                {detail && <small>{detail}</small>}
              </dd>
            </div>
          ),
        )}
      </dl>
    </section>
  );
}
