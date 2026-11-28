import { TriangleAlert } from 'lucide-react'
import { Modal } from './Modal'

/**
 * 应用内确认弹窗（替代 window.confirm）。
 *
 * Tauri 的 WebView2 下原生 `window.confirm` 不可靠（可能不弹窗直接返回 true，
 * 导致删除操作无确认直接执行），所有破坏性操作一律走这里。
 */

export interface ConfirmRequest {
  title: string
  description?: string
  /** 确认按钮文字，默认「确认」 */
  confirmLabel?: string
  /** 破坏性操作：确认按钮显示为红色危险样式 */
  danger?: boolean
  onConfirm: () => void
}

export function ConfirmDialog({
  request,
  onClose,
}: {
  request: ConfirmRequest | null
  onClose: () => void
}) {
  if (!request) return null
  return (
    <Modal
      open
      onClose={onClose}
      title={request.title}
      className="max-w-md"
      footer={
        <>
          <button type="button" onClick={onClose} className="sb-btn h-8 px-3 text-[12.5px]">
            取消
          </button>
          <button
            type="button"
            autoFocus
            onClick={() => {
              onClose()
              request.onConfirm()
            }}
            className={
              request.danger
                ? 'sb-btn h-8 border-danger/60 bg-danger px-3 text-[12.5px] text-white hover:opacity-90'
                : 'sb-btn sb-btn-primary h-8 px-3 text-[12.5px]'
            }
          >
            {request.danger ? <TriangleAlert className="size-3.5" /> : null}
            {request.confirmLabel ?? '确认'}
          </button>
        </>
      }
    >
      {request.description ? (
        <div className="flex items-start gap-2.5">
          {request.danger ? <TriangleAlert className="mt-0.5 size-4 shrink-0 text-danger" /> : null}
          <p className="text-[13px] leading-relaxed text-ink-2">{request.description}</p>
        </div>
      ) : null}
    </Modal>
  )
}
