package creative.lantid.nella;

import android.os.Bundle;
import android.view.WindowManager;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // App-local plugins must be registered before the bridge starts.
        registerPlugin(NellaShellPlugin.class);
        super.onCreate(savedInstanceState);
        // Balances and account numbers never appear in screenshots, screen
        // recordings or the recent-apps thumbnail. src/lib/secure-screen.ts
        // can lift this for a moment (e.g. the camera preview) and restore it.
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
    }
}
