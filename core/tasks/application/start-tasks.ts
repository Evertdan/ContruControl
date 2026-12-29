import { makeAccountPart } from '@/core/account/application/export-account';
import { eraseClosedAccounts } from '@/core/account/application/close-account';
import { makeLogPdf } from '@/core/daily-logs/application/log-pdf';
import { makeEstimatePdf } from '@/core/estimates/application/estimate-pdf';
import { makeCollectionPdf } from '@/core/finance/application/collection-pdf';
import { makeExport } from '@/core/exports/application/export-list';
import { makeThumbnail } from '@/core/files/application/make-thumbnail';
import { makeReport } from '@/core/finance/application/report-pdf';
import { sendNoticeMail } from '@/core/notifications/application/mail';
import { sendPush } from '@/core/notifications/application/push';
import { watchAll } from '@/core/notifications/application/watch';
import { expireAllQuotes } from '@/core/quotes/application/expire';
import { makeOrderPdf } from '@/core/orders/application/share-order';
import { makeReceiptPdf } from '@/core/people/application/receipt-pdf';
import { makeQuotePdf } from '@/core/quotes/application/quote-pdf';
import { forgetOldChanges } from '@/core/sync/application/pull';
import { database } from '@/db/client';
import { reportError } from '@/lib/server/monitor';
import { runTasks, type TaskHandlers } from './run-tasks';

// Each story adds here the work of its tasks.
const handlers: TaskHandlers = {
  'file.thumbnail': (data, save) => makeThumbnail(data, save),
  'quote.pdf': (data) => makeQuotePdf(data),
  'daily_log.pdf': (data) => makeLogPdf(data),
  'receipt.pdf': (data) => makeReceiptPdf(data),
  'estimate.pdf': (data) => makeEstimatePdf(data),
  'collection.pdf': (data) => makeCollectionPdf(data),
  'order.pdf': (data) => makeOrderPdf(data),
  'notification.push': (data) => sendPush(data),
  'notification.mail': (data) => sendNoticeMail(data),
  'report.pdf': (data) => makeReport(data),
  'export.pdf': (data) => makeExport(data),
  'account.export': (data, save) => makeAccountPart(data, save),
};

const [HOUR, QUARTER] = [3_600_000, 900_000];
/** Every hour and not once a day, because midnight arrives at a different time in each company. */
export async function expireEveryHour() {
  setInterval(() => void expire(), HOUR).unref();
  await expire();
}
/** Often, because the list of the day is asked for from ten in the morning of each company. */
export async function watchEveryQuarter() {
  await watchAll(database()).catch(reportError);
  setTimeout(() => void watchEveryQuarter(), QUARTER).unref(); // after the previous one ends, so two never overlap
}
async function expire() {
  await expireAllQuotes(database()).catch(reportError);
  await forgetOldChanges(database()).catch(reportError);
  await eraseClosedAccounts().catch(reportError);
}

/**
 * Runs with the server; a failure here does not stop the app. Closing the app does not wait for
 * the running tasks: the queue gives them up after 5 minutes and tries them again.
 */
export async function startTasks() {
  void expireEveryHour();
  void watchEveryQuarter();
  try {
    await runTasks(database(), process.env.DATABASE_URL!, handlers);
  } catch (error) {
    reportError(error);
  }
}
