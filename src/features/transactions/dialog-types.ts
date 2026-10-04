export type ToastTone = "success" | "info" | "error";
export type ToastFn = (message: string, tone?: ToastTone) => void;
