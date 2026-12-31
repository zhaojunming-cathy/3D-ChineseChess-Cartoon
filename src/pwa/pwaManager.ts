interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export class PwaManager {
  private deferredPrompt: BeforeInstallPromptEvent | null = null;
  public isOnline = navigator.onLine;
  private onStateChange?: () => void;

  constructor(onStateChange?: () => void) {
    this.onStateChange = onStateChange;

    window.addEventListener('online', () => {
      this.isOnline = true;
      this.onStateChange?.();
    });
    window.addEventListener('offline', () => {
      this.isOnline = false;
      this.onStateChange?.();
    });

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredPrompt = e as BeforeInstallPromptEvent;
      this.onStateChange?.();
    });

    window.addEventListener('appinstalled', () => {
      this.deferredPrompt = null;
      this.onStateChange?.();
    });
  }

  public get isStandalone(): boolean {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      Boolean((window.navigator as unknown as { standalone?: boolean }).standalone)
    );
  }

  public get canPromptInstall(): boolean {
    return this.deferredPrompt !== null;
  }

  public registerServiceWorker(): void {
    if (!('serviceWorker' in navigator)) return;
    // Only register Service Worker in production build (import.meta.env.PROD)
    // so Vite dev HMR never gets cached stale modules.
    if (!import.meta.env.PROD) return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // ignore SW registration failure in restricted webviews
      });
    });
  }

  public async triggerInstall(onFallbackHint: (msg: string) => void): Promise<void> {
    if (this.isStandalone) {
      onFallbackHint('当前已在独立全屏应用模式运行，全部单机模式已支持断网畅玩！');
      return;
    }
    if (this.deferredPrompt) {
      await this.deferredPrompt.prompt();
      await this.deferredPrompt.userChoice;
      this.deferredPrompt = null;
      this.onStateChange?.();
      return;
    }
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
    if (isIos) {
      onFallbackHint('iOS Safari 请点底部「分享」图标 → 选择「添加到主屏幕」，即可全屏离线畅玩。');
    } else {
      onFallbackHint('可在浏览器地址栏右侧点击「安装应用」或菜单「添加到主屏幕」离线使用。');
    }
  }
}
