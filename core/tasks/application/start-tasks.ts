import { sql } from 'drizzle-orm';
import { makeAccountPart } from '@/core/account/application/export-account';
import { sendTwoStepsMail } from '@/core/access/application/remove-two-steps';
import { eraseClosedAccounts } from '@/core/account/application/close-account';
import { announceRenewals, sendRenewalMail } from '@/core/billing/application/announce-renewals';
import { reconcilePlans } from '@/core/billing/application/stop-and-review';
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
  'renewal.mail': (data) => sendRenewalMail(data),
  'two-steps.mail': (data) => sendTwoStepsMail(data),
  'report.pdf': (data) => makeReport(data),
  'export.pdf': (data) => makeExport(data),
  'account.export': (data, save) => makeAccountPart(data, save),
};

const [DAY, HOUR, QUARTER] = [86_400_000, 3_600_000, 900_000];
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
/** Finds the payments and the ended plans whose notice from the billing service was lost. */
export async function reviewPlansEveryDay() {
  await reconcilePlans(database()).catch(reportError);
  setTimeout(() => void reviewPlansEveryDay(), DAY).unref();
}
async function expire() {
  await expireAllQuotes(database()).catch(reportError);
  await forgetOldChanges(database()).catch(reportError);
  await announceRenewals(database()).catch(reportError);
  await eraseClosedAccounts().catch(reportError);
}

/** The server is busy when it starts, and a connection can run out of time. Opens one for each work, so neither loses its first turn. */
async function baseAnswers() {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const opened = await Promise.allSettled([1, 2, 3].map(() => database().execute(sql`select 1`)));
    if (opened.every(({ status }) => status === 'fulfilled')) return;
    await new Promise((done) => setTimeout(done, 1000));
  }
}

/**
 * Runs with the server; a failure here does not stop the app. Closing the app does not wait for
 * the running tasks: the queue gives them up after 5 minutes and tries them again.
 */
export async function startTasks() {
  void baseAnswers().then(() => {
    void expireEveryHour();
    void watchEveryQuarter();
    void reviewPlansEveryDay();
  });
  try {
    await runTasks(database(), process.env.DATABASE_URL!, handlers);
  } catch (error) {
    reportError(error);
  }
}
