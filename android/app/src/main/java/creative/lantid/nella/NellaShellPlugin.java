package creative.lantid.nella;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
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
 *
 * openNotificationSettings(): the phone's notification settings for Nella,
 * for a customer who said no to the system dialog and wants alerts after all
 * (Settings → Notifications in the app). Android 13+ never shows the dialog
 * again once refused, so this is the only way back.
 */
@CapacitorPlugin(name = "NellaShell")
public class NellaShellPlugin extends Plugin {

    @PluginMethod
    public void pushStatus(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("configured", getContext().getResources().getBoolean(R.bool.nella_push_configured));
        call.resolve(ret);
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        String pkg = getContext().getPackageName();
        Intent intent;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
            intent.putExtra(Settings.EXTRA_APP_PACKAGE, pkg);
        } else {
            intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.fromParts("package", pkg, null));
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getActivity().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not open notification settings", e);
        }
    }
}
