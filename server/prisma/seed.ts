import '../src/config/index.js';
import { PrismaClient } from '@prisma/client';
import {
  DEFAULT_PROBLEM_COLUMN_MAPPING,
  DEFAULT_SCHEDULE_COLUMN_MAPPING,
  OFFICIAL_ITI_LINKS,
} from '@cloudhub/shared';

const prisma = new PrismaClient();

/**
 * Clean, production-safe seed:
 * - Registers the 3 REAL ITI external integrations (with exact Sheet IDs, GIDs, and Drive Folder ID)
 * - Initializes default RotationSettings (no invented student roster!)
 * - Seeds the developer Command Vault reference entries
 *
 * Does NOT insert fake announcements, fake exams, fake bus reports, or fake students.
 */
async function main() {
  console.log('Seeding CloudHub (clean ITI configuration)...');

  // 1. Register real ITI integrations
  await prisma.externalIntegration.upsert({
    where: { key: 'schedule-main' },
    update: {
      sourceId: process.env.GOOGLE_SCHEDULE_SHEET_ID || OFFICIAL_ITI_LINKS.weeklySchedule.spreadsheetId,
      sheetName: process.env.GOOGLE_SCHEDULE_SHEET_GID || OFFICIAL_ITI_LINKS.weeklySchedule.gid,
    },
    create: {
      key: 'schedule-main',
      type: 'GOOGLE_SHEETS_SCHEDULE',
      name: 'ITI Weekly Schedule (Google Sheets)',
      sourceId: process.env.GOOGLE_SCHEDULE_SHEET_ID || OFFICIAL_ITI_LINKS.weeklySchedule.spreadsheetId,
      sheetName: process.env.GOOGLE_SCHEDULE_SHEET_GID || OFFICIAL_ITI_LINKS.weeklySchedule.gid,
      columnMapping: DEFAULT_SCHEDULE_COLUMN_MAPPING,
      lastStatus: 'IDLE',
      lastError: null,
    },
  });

  await prisma.externalIntegration.upsert({
    where: { key: 'problems-main' },
    update: {
      sourceId: process.env.GOOGLE_PROBLEMS_SHEET_ID || OFFICIAL_ITI_LINKS.problemsSheet.spreadsheetId,
      sheetName: process.env.GOOGLE_PROBLEMS_SHEET_GID || OFFICIAL_ITI_LINKS.problemsSheet.gid,
    },
    create: {
      key: 'problems-main',
      type: 'GOOGLE_SHEETS_PROBLEMS',
      name: 'ITI Problem-Solving Rotation (Google Sheets)',
      sourceId: process.env.GOOGLE_PROBLEMS_SHEET_ID || OFFICIAL_ITI_LINKS.problemsSheet.spreadsheetId,
      sheetName: process.env.GOOGLE_PROBLEMS_SHEET_GID || OFFICIAL_ITI_LINKS.problemsSheet.gid,
      columnMapping: DEFAULT_PROBLEM_COLUMN_MAPPING,
      lastStatus: 'IDLE',
      lastError: null,
    },
  });

  await prisma.externalIntegration.upsert({
    where: { key: 'drive-library' },
    update: {
      sourceId: process.env.GOOGLE_DRIVE_FOLDER_ID || OFFICIAL_ITI_LINKS.driveFolder.folderId,
    },
    create: {
      key: 'drive-library',
      type: 'GOOGLE_DRIVE_FOLDER',
      name: 'Complete ITI Google Drive',
      sourceId: process.env.GOOGLE_DRIVE_FOLDER_ID || OFFICIAL_ITI_LINKS.driveFolder.folderId,
      columnMapping: {},
      lastStatus: 'IDLE',
      lastError: null,
    },
  });

  // 2. Default rotation settings (Sun–Thu training days, 2 students/day, Africa/Cairo)
  await prisma.rotationSettings.upsert({
    where: { id: 'default' },
    update: {},
    create: {
      id: 'default',
      activeWeekdays: [0, 1, 2, 3, 4],
      studentsPerDay: 2,
      timezone: process.env.SYNC_TIMEZONE || 'Africa/Cairo',
      submissionDeadlineHour: 23,
    },
  });

  // 3. Seed official ITI bus booking link entry (no fake confirmations or schedules)
  if ((await prisma.busRoute.count()) === 0) {
    await prisma.busRoute.create({
      data: {
        name: 'Official ITI Bus Booking Portal',
        departurePoint: 'See ITI portal for active pickup points',
        destination: 'ITI Smart Village',
        scheduleTimes: [],
        bookingPortalUrl: OFFICIAL_ITI_LINKS.busBooking.url,
        bookingDeadlineNote: 'Requires your official ITI login. CloudHub does not store passwords or automate booking.',
      },
    });
  }

  // 4. Developer Command Vault (reference material only)
  if ((await prisma.commandEntry.count()) === 0) {
    await prisma.commandEntry.createMany({
      data: [
        {
          category: 'Linux',
          title: 'Inspect Listening Ports & Processes',
          command: 'ss -tulnp',
          explanation: 'Lists all listening TCP/UDP sockets along with their owning process PID and name.',
          example: 'sudo ss -tulnp | grep 5432',
          tags: ['networking', 'ports', 'sockets'],
        },
        {
          category: 'Docker',
          title: 'Follow Container Logs with Timestamps',
          command: 'docker logs -f --tail 100 -t <container>',
          explanation: 'Streams the last 100 log lines of a running container with ISO timestamps.',
          example: 'docker logs -f --tail 100 -t cloudhub-server',
          tags: ['containers', 'debugging'],
        },
        {
          category: 'Kubernetes',
          title: 'Debug Failing Pod Events & Previous Logs',
          command: 'kubectl describe pod <pod> && kubectl logs <pod> --previous',
          explanation: 'Shows scheduler/kubelet events and stdout/stderr from the last crashed container instance.',
          example: 'kubectl logs api-7d9f8b-xyz --previous -n prod',
          tags: ['k8s', 'crashloopbackoff'],
        },
        {
          category: 'Git',
          title: 'Interactive Rebase Last N Commits',
          command: 'git rebase -i HEAD~3',
          explanation: 'Squash, reword, or reorder your last 3 local commits before opening a pull request.',
          example: 'git rebase -i HEAD~3',
          tags: ['git', 'cleanup'],
        },
        {
          category: 'Bash',
          title: 'Top 5 Client IPs with HTTP 5xx in Access Log',
          command: "awk '$9 ~ /^5/ {print $1}' access.log | sort | uniq -c | sort -nr | head -n 5",
          explanation: 'Filters 5xx status codes in column 9, counts unique client IPs, and sorts descending.',
          example: "awk '$9 ~ /^5/ {print $1}' /var/log/nginx/access.log | sort | uniq -c | sort -nr | head -n 5",
          tags: ['awk', 'logs', 'pipeline'],
        },
        {
          category: 'Networking',
          title: 'Trace DNS Resolution & TTL',
          command: 'dig +noall +answer <domain> A',
          explanation: 'Queries DNS A records cleanly without verbose sections.',
          example: 'dig +noall +answer github.com A',
          tags: ['dns', 'dig'],
        },
        {
          category: 'AWS',
          title: 'Verify Active IAM Caller Identity',
          command: 'aws sts get-caller-identity',
          explanation: 'Confirms which AWS account, user, or assumed IAM role your CLI session is currently using.',
          example: 'aws sts get-caller-identity --output table',
          tags: ['iam', 'sts', 'aws-cli'],
        },
        {
          category: 'Troubleshooting',
          title: 'Find Largest Directories on Disk',
          command: 'du -xh --max-depth=1 /var | sort -hr | head -n 10',
          explanation: 'Quickly identifies which subdirectory is filling up the filesystem without crossing mount points.',
          example: 'sudo du -xh --max-depth=1 /var/lib/docker | sort -hr',
          tags: ['disk', 'storage'],
        },
      ],
    });
  }

  console.log('Clean seed complete! Run sync via worker or /admin/sync to import live ITI Sheets & Drive.');
}

main()
  .catch((e) => {
    console.error('Seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
