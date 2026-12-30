import { older } from './version'

// The Android app (android/) runs the site in a WebView and adds this bridge.
type Native = {
  share(title: string, text: string, url: string): void
  copy(text: string): void
}

/** The app you can download here right now (public/cueup.apk). Filled in by vite.config.ts. */
declare const __APK_VERSION__: string | undefined
const offered = typeof __APK_VERSION__ === 'string' ? __APK_VERSION__ : null

export const native: Native | undefined = (window as unknown as { CueUpNative?: Native }).CueUpNative

/** True inside the Android app. */
export const inApp = !!native
/** Which version of the app this is. */
const appVersion = /\bCueUpAndroid\/(\d+(?:\.\d+)*)/.exec(navigator.userAgent)?.[1] ?? null

/** The newer version of the app, if there is one. The website updates itself, the app around it doesn't. */
export const appUpdate = appVersion && offered && older(appVersion, offered) ? offered : null

/** Up to 1.1.0 the app had no way to pick a file, and the button did nothing. */
export const canPickFile = !appVersion || older('1.1.0', appVersion)
