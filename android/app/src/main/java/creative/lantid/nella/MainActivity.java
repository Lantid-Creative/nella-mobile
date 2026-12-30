package creative.lantid.nella;

import android.os.Bundle;
import android.view.WindowManager;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    // MASTER SWITCH. Owner decision (30 Dec 2026, audit 2 app-auth-4):
    // screenshots are blocked everywhere in the app, which also hides it in
    // the recent-apps view. Keep SCREENSHOTS_BLOCKED in
    // src/lib/secure-screen.ts the same.
    private static final boolean SCREENSHOTS_BLOCKED = true;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // App-local plugins must be registered before the bridge starts.
        registerPlugin(NellaShellPlugin.class);
        super.onCreate(savedInstanceState);
        // Balances and account numbers never appear in screenshots, screen
        // recordings or the recent-apps thumbnail. src/lib/secure-screen.ts
        // can lift this for a moment (e.g. the camera preview) and restore it.
        if (SCREENSHOTS_BLOCKED) {
            getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
        }
    }
}
