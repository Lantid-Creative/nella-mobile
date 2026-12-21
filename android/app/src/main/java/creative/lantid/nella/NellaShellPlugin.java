package creative.lantid.nella;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Small facts about this native build that the web layer cannot see.
 *
 * pushStatus(): whether Firebase was configured when this APK was built
 * (android/app/google-services.json present). The push plugin crashes the
 * app if it registers without Firebase, so src/lib/push.ts asks first.
 */
@CapacitorPlugin(name = "NellaShell")
public class NellaShellPlugin extends Plugin {

    @PluginMethod
    public void pushStatus(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("configured", getContext().getResources().getBoolean(R.bool.nella_push_configured));
        call.resolve(ret);
    }
}
