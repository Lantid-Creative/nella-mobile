package creative.lantid.nella;

import android.app.Activity;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.ContactsContract;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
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
 *
 * pickContactPhone(): "Choose from contacts" for airtime, data and
 * Nella-to-Nella sends (src/lib/contacts.ts). Opens the phone's own contact
 * picker on phone numbers; Android gives the app one-time read access to the
 * single row the customer taps, so no READ_CONTACTS permission is declared or
 * asked for and the address book is never read. Resolves
 * { cancelled, number?, name? }.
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

    @PluginMethod
    public void pickContactPhone(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_PICK, ContactsContract.CommonDataKinds.Phone.CONTENT_URI);
        try {
            startActivityForResult(call, intent, "contactPhonePicked");
        } catch (Exception e) {
            call.reject("Could not open contacts", e);
        }
    }

    @ActivityCallback
    private void contactPhonePicked(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }
        JSObject ret = new JSObject();
        Intent data = result.getData();
        Uri picked = data != null ? data.getData() : null;
        if (result.getResultCode() != Activity.RESULT_OK || picked == null) {
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }
        String[] projection = {
            ContactsContract.CommonDataKinds.Phone.NUMBER,
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME
        };
        try (Cursor cursor = getContext().getContentResolver().query(picked, projection, null, null, null)) {
            ret.put("cancelled", false);
            if (cursor != null && cursor.moveToFirst()) {
                String number = cursor.getString(0);
                String name = cursor.getString(1);
                ret.put("number", number != null ? number : "");
                ret.put("name", name != null ? name : "");
            }
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Could not read that contact", e);
        }
    }
}
