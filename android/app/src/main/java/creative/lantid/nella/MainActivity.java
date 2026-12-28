package creative.lantid.nella;

import android.os.Bundle;
import android.view.WindowManager;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    // MASTER SWITCH (owner, 28 Dec 2026): screenshots are allowed for now.
    // Set to true to block them again, together with SCREENSHOTS_BLOCKED in
    // src/lib/secure-screen.ts.
    private static final boolean SCREENSHOTS_BLOCKED = false;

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
