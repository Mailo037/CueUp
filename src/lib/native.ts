// The Android app (android/) runs the site in a WebView and adds this bridge.
type Native = {
  share(title: string, text: string, url: string): void
  copy(text: string): void
}

export const native: Native | undefined = (window as unknown as { CueUpNative?: Native }).CueUpNative

/** True inside the Android app. */
export const inApp = !!native
