package creative.lantid.nella;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

/**
 * Home-screen widget "Nella quick actions".
 *
 * Four shortcuts — Send money, Pay a bill, Snap to pay, Ask Nella — each a
 * deep link (creative.lantid.nella://chat?do=send|bill|snap|ask) that opens
 * the app on the chat; src/lib/deep-links.ts hands the action to the chat.
 * It never shows a balance or any account data (privacy: the home screen is
 * visible to anyone holding the phone), so it needs no updates or network.
 */
public class QuickActionsWidget extends AppWidgetProvider {

    private static final String SCHEME = "creative.lantid.nella";

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] widgetIds) {
        for (int id : widgetIds) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.quick_actions_widget);
            views.setOnClickPendingIntent(R.id.widget_send, action(context, "send", 1));
            views.setOnClickPendingIntent(R.id.widget_bill, action(context, "bill", 2));
            views.setOnClickPendingIntent(R.id.widget_snap, action(context, "snap", 3));
            views.setOnClickPendingIntent(R.id.widget_ask, action(context, "ask", 4));
            views.setOnClickPendingIntent(R.id.widget_header, action(context, "ask", 5));
            manager.updateAppWidget(id, views);
        }
    }

    private static PendingIntent action(Context context, String action, int requestCode) {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(SCHEME + "://chat?do=" + action));
        intent.setClass(context, MainActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }
}
