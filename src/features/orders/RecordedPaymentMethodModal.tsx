import { useEffect, useId, useRef, useState } from 'react'
import type { OrderRecord } from '../../app/types'
import './RecordedPaymentMethodModal.css'

type Payment = OrderRecord['payments'][number]
type Props = {
  order: OrderRecord
  methods: string[]
  busy: boolean
  formatMoney: (value: number) => string
  onClose: () => void
  onSave: (order: OrderRecord, payment: Payment, method: string, reason: string) => Promise<{ok: boolean; message: string}>
}

const methodKey = (method: string) => method.trim().toUpperCase()
const kindLabel = (kind: string) => kind === 'debt_close' ? 'Закрытие долга' : kind === 'extra' ? 'Доплата' : 'Первичная оплата'
const formatPaymentDate = (date: string) => {
  const match = date?.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return match ? match[3]+'.'+match[2]+'.'+match[1] : date || 'Без даты'
}

export function RecordedPaymentMethodModal({order, methods, busy, formatMoney, onClose, onSave}: Props) {
  const payments = (order.payments || []).filter(p => Number.isSafeInteger(Number(p.id)) && Number(p.id) > 0)
  const [paymentId, setPaymentId] = useState(() => Number(payments[0]?.id || 0))
  const [method, setMethod] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const lock = useRef(false)
  const formRef = useRef<HTMLFormElement>(null)
  const uid = useId()
  const payment = payments.find(p => Number(p.id) === paymentId)
  const current = methodKey(payment?.method || '')
  const choices = [...new Map((methods || []).map(m => m.trim()).filter(Boolean).map(m => [methodKey(m), m])).values()]
  const disabled = busy || submitting
  const canSave = !disabled && !!payment && !!reason.trim() && reason.length <= 500 &&
    !!method && methodKey(method) !== current && choices.some(choice => choice === method)

  useEffect(() => {
    const opener = document.activeElement
    formRef.current?.querySelector<HTMLInputElement>('input:checked')?.focus({preventScroll:true})
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({preventScroll:true})
    }
  }, [])

  function selectPayment(id: number) {
    if (id === paymentId) return
    setPaymentId(id)
    setMethod('')
    setReason('')
    setError('')
  }

  async function save() {
    if (!canSave || !payment || lock.current) return
    lock.current = true
    setSubmitting(true)
    setError('')
    try {
      const result = await onSave(order, payment, method, reason.trim())
      if (result.ok) onClose()
      else setError(result.message)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось изменить способ оплаты.')
    } finally {
      lock.current = false
      setSubmitting(false)
    }
  }

  return (
    <div className="modal-backdrop recorded-payment-backdrop" role="presentation"
      onMouseDown={event => { if (event.target === event.currentTarget && !disabled && !lock.current) onClose() }}>
      <form ref={formRef} className="modal-card recorded-payment-modal" role="dialog"
        aria-modal="true" aria-labelledby={uid+'-title'}
        onKeyDown={event => {
          if (event.key === 'Escape' && !disabled && !lock.current) { event.preventDefault(); event.stopPropagation(); onClose() }
          if (event.key === 'Tab') {
            const focusable = [...(formRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled)') || [])]
              .filter(element => !(element instanceof HTMLInputElement) || element.type !== 'radio' || element.checked ||
                !formRef.current?.querySelector('input[name="'+element.name+'"]:checked'))
            const first = focusable[0], last = focusable.at(-1)
            if (event.shiftKey && document.activeElement === first && last) { event.preventDefault(); last.focus() }
            if (!event.shiftKey && document.activeElement === last && first) { event.preventDefault(); first.focus() }
          }
        }}
        onSubmit={event => { event.preventDefault(); void save() }}>
        <header className="rpm-header">
          <div className="rpm-heading">
            <h2 id={uid+'-title'}>Изменить способ оплаты</h2>
            <div className="rpm-order-id">{order.external_id}</div>
          </div>
          <button className="rpm-close" type="button" aria-label="Закрыть" title="Закрыть" disabled={disabled} onClick={onClose}>×</button>
        </header>
        <div className="rpm-body">
          <fieldset className="rpm-section" disabled={disabled}>
            <legend>Проведённые оплаты</legend>
            <div className="rpm-payment-list">
              {payments.map(p => {
                const id = Number(p.id), selected = id === paymentId
                return <label key={id} className="rpm-payment" data-selected={selected}>
                  <input type="radio" name={uid+'-payment'} checked={selected} onChange={() => selectPayment(id)}/>
                  <span className="rpm-payment-info">
                    <strong>{kindLabel(p.paymentKind)}</strong>
                    <small>{formatPaymentDate(p.paymentDate)}</small>
                  </span>
                  <span className="rpm-payment-value">
                    <strong>{formatMoney(p.amount)} ₸</strong>
                    <small>{p.method || 'Не указан'}</small>
                  </span>
                </label>
              })}
              {!payments.length && <p className="rpm-empty">Нет проведённых оплат.</p>}
            </div>
          </fieldset>
          <fieldset className="rpm-section" disabled={disabled || !payment}>
            <legend>Новый способ оплаты</legend>
            <div className="rpm-method-grid">
              {choices.map(choice => {
                const isCurrent = methodKey(choice) === current
                const selected = method === choice
                return <label key={methodKey(choice)} className="rpm-method" data-selected={selected} data-current={isCurrent}>
                  <input type="radio" name={uid+'-method'} checked={selected} disabled={isCurrent}
                    onChange={() => { setMethod(choice); setError('') }}/>
                  <span className="rpm-method-text"><strong>{choice}</strong>{isCurrent && <small>Текущий</small>}</span>
                </label>
              })}
              {!choices.some(choice => methodKey(choice) !== current) && <p className="rpm-empty">Нет других доступных способов оплаты.</p>}
            </div>
          </fieldset>
          <div className="rpm-section">
            <label className="rpm-reason-label" htmlFor={uid+'-reason'}>Причина изменения <span aria-hidden="true">*</span></label>
            <textarea id={uid+'-reason'} required maxLength={500} rows={3} disabled={disabled}
              placeholder="Например, клиент изменил способ оплаты"
              value={reason} onChange={event => { setReason(event.target.value); setError('') }}/>
          </div>
          {error && <div className="rpm-error" role="alert">{error}</div>}
        </div>
        <footer className="rpm-footer">
          <button className="secondary" type="button" disabled={disabled} onClick={onClose}>Отмена</button>
          <button className="primary" type="submit" disabled={!canSave}>{disabled ? 'Сохранение…' : 'Сохранить'}</button>
        </footer>
      </form>
    </div>
  )
}
