import React from 'react';

// ─────────────────────────────────────────────────────────────
// SHARED ICON
// ─────────────────────────────────────────────────────────────
const CloseIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
  </svg>
);

// ─────────────────────────────────────────────────────────────
// BADGE (e.g., CASH, JAMA, BILLED)
// ─────────────────────────────────────────────────────────────
export const ModalBadge = ({ label, color }) => (
  <span style={{
    fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px',
    color: color, background: 'rgba(255,255,255,0.03)', border: `1px solid ${color}`,
    padding: '3px 8px', borderRadius: '4px'
  }}>
    {label}
  </span>
);

// ─────────────────────────────────────────────────────────────
// DATA POINT (Label -> Value)
// ─────────────────────────────────────────────────────────────
export const ModalDataPoint = ({ label, value, isMonospace, isHighlight, highlightColor }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
    <span style={{ fontSize: '0.68rem', fontWeight: 600, color: 'var(--ink-fg-3)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
      {label}
    </span>
    <span className={isMonospace ? 'monospace tabular' : ''} style={{
      fontSize: isHighlight ? '1.15rem' : '0.85rem',
      fontWeight: isHighlight ? 700 : 500,
      color: highlightColor || 'var(--ink-fg)',
      lineHeight: 1.3
    }}>
      {value}
    </span>
  </div>
);

// ─────────────────────────────────────────────────────────────
// MAIN MODAL WRAPPER
// ─────────────────────────────────────────────────────────────
export const TransactionModal = ({
  isOpen, onClose, title, badgeLabel, badgeColor, idLabel,
  children, onDelete, onEdit, editLabel = "Edit Record", isDarkMode = false
}) => {
  if (!isOpen) return null;

  return (
    <div
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{
        position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.7)', backdropFilter: 'blur(4px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '20px',
      }}
    >
      <div style={{
        background: 'var(--ink-0)', width: '100%', maxWidth: '520px', borderRadius: '14px',
        border: '1px solid var(--ink-3)', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.5)',
        display: 'flex', flexDirection: 'column', overflow: 'hidden',
      }}>

        {/* HEADER */}
        <div style={{ padding: '18px 22px', background: 'var(--ink-1)', borderBottom: '1px solid var(--ink-3)', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {badgeLabel && <ModalBadge label={badgeLabel} color={badgeColor} />}
              {idLabel && <span style={{ fontSize: '0.75rem', color: 'var(--ink-fg-3)', fontWeight: 500 }} className="monospace">{idLabel}</span>}
            </div>
            <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 600, color: 'var(--ink-fg)', fontFamily: "'Plus Jakarta Sans', sans-serif", lineHeight: 1.35 }}>{title}</h3>
          </div>
          <button onClick={onClose} aria-label="Close" style={{ background: 'var(--ink-0)', border: '1px solid var(--ink-3)', color: 'var(--ink-fg-2)', borderRadius: '8px', width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 }}>
            <CloseIcon />
          </button>
        </div>

        {/* BODY */}
        <div style={{ padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: '16px', overflowY: 'auto', maxHeight: '65vh' }}>
          {children}
        </div>

        {/* FOOTER */}
        <div style={{ padding: '14px 22px', borderTop: '1px solid var(--ink-3)', background: 'var(--ink-1)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            {onDelete && (
              <button onClick={onDelete} style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 12px', background: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.3)', color: 'var(--ink-danger)', borderRadius: '7px', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer' }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6" /><path d="M19 6l-2 14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L5 6" /></svg>
                Delete
              </button>
            )}
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button onClick={onClose} style={{ padding: '8px 16px', background: 'var(--ink-0)', border: '1px solid var(--ink-3)', color: 'var(--ink-fg)', borderRadius: '7px', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer' }}>Close</button>
            {onEdit && (
              <button onClick={onEdit} style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 16px', background: 'var(--brand-primary)', border: 'none', color: '#fff', borderRadius: '7px', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer' }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" /></svg>
                {editLabel}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};