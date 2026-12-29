I’ll trace the product from the visible screens and navigation into the supporting business logic, then reconcile the two sides so the document distinguishes usable features from system-only or incomplete capabilities. I’ll keep this read-only and base every claim on the implementation.

Search complete: Analyze client product

Searched codebase for "client folder taskflow workspace user-facing product functionality", no results

Searched codebase for "notifications settings exports auth screens role-based UI dashboard modules", no results

Searched for files matching `**/client/**`, 160 matches

Searched for files matching `**/client/**/*.{ts,tsx,js,jsx,vue,react,html,scss,css,mdx}`, 146 matches

Searched for regex `route|routes|navigation|router|dashboard|layout|sidebar|header|footer` (`**/client/**`), 1001 results

Searched for regex `CRUD|create|read|update|delete|form|table|dialog|modal|card|tabs` (`**/client/**`), 1001 results

Searched for regex `auth|login|logout|register|role|permission|user|session` (`**/client/**`), 1001 results

Searched for regex `export|export.*data|download|import|upload|csv|xlsx` (`**/client/**`), 1001 results

Searched for regex `filter|sort|search|pagination|incomplete|placeholder` (`**/client/**`), 464 results

Searched for files matching `**/client/**/*{screen,page,module,route,app,layout}*.{ts,tsx,js,jsx}`, 9 matches

Searched for files matching `**/client/src/App.tsx`, 1 match

Searched for files matching `**/client/src/components/dashboard/DashboardLayout.tsx`, 1 match

Searched for files matching `**/client/src/components/security/ProtectedRoute.tsx`, 1 match

Searched for files matching `**/client/src/components/security/PublicRoute.tsx`, 1 match

Searched for files matching `**/client/src/components/dashboard/sidebar/AppSidebar.tsx`, 1 match

Searched for files matching `**/client/src/pages/LandingPage.tsx`, 1 match

Searched for files matching `**/client/src/pages/VerifyEmail.tsx`, 1 match

Searched for files matching `**/client/src/pages/ResetPassword.tsx`, 1 match

Searched for files matching `**/client/src/pages/ForgotPassword.tsx`, 1 match

Search complete: Analyze server capabilities

Searched codebase for "server folder business capabilities analysis routes authentication authorization roles permissions", 24 results

Searched codebase for "modules services controllers validation notifications file handling reporting export", 27 results

Searched for files matching `**/server/**`, 95 matches

Searched for files matching `**/routes/**`, 1 match

Searched for files matching `**/auth/**`, 6 matches

Searched for files matching `**/permissions/**`, no matches

Searched for files matching `**/roles/**`, 3 matches

Searched for files matching `**/services/**`, 3 matches

Searched for files matching `**/controllers/**`, 1 match

Searched for files matching `**/validation/**`, no matches

Searched for files matching `**/notifications/**`, 1 match

Searched for files matching `**/reporting/**`, no matches

Searched for files matching `**/db/**`, 3 matches

Searched for files matching `**/seed/**`, no matches

Searched for regex `CRUD|create|read|update|delete` (`**/server/**`), 1001 results

Searched for regex `authentication|authorization|token|jwt|bcrypt` (`**/server/**`), 313 results

Searched for regex `role|permission|middleware|policy` (`**/server/**`), 1001 results

Searched for regex `reporting|export|file|upload|storage` (`**/server/**`), 533 results

Searched for regex `notification|email|sms|webhook` (`**/server/**`), 1001 results

Searched for files matching `**/models/**`, no matches

Searched for files matching `**/migrations/**`, no matches

Searched codebase for "business capabilities server implementation routes services controllers", 28 results

Searched codebase for "authentication authorization roles permissions middleware", 19 results

Searched for files matching `**/server/**`, 95 matches

Searched for files matching `**/routes/**`, 1 match

Searched for files matching `**/auth/**`, 6 matches

Searched for files matching `**/permissions/**`, no matches

Searched for files matching `**/roles/**`, 3 matches

Searched for files matching `**/services/**`, 3 matches

Searched for files matching `**/controllers/**`, 1 match

Searched for files matching `**/validation/**`, no matches

Searched for files matching `**/notifications/**`, 1 match

Searched for files matching `**/reporting/**`, no matches

Searched for files matching `**/db/**`, 3 matches

Searched for files matching `**/seed/**`, no matches

Searched for regex `CRUD|create|read|update|delete` (`**/server/**`), 1001 results

Searched for regex `authentication|authorization|token|jwt|bcrypt` (`**/server/**`), 313 results

Searched for regex `role|permission|middleware|policy` (`**/server/**`), 1001 results

Searched for regex `reporting|export|file|upload|storage` (`**/server/**`), 533 results

Searched for regex `notification|email|sms|webhook` (`**/server/**`), 1001 results

Searched for files matching `**/models/**`, no matches

Searched for files matching `**/migrations/**`, no matches

The first pass confirms this is a workspace-based operations platform combining task execution, HR administration, communication, and administrative controls, with permissions shaping both navigation and access. I’m now checking each module’s actual screens and business rules, especially where the menu suggests more than the current UI exposes.

Ran terminal command: Get-ChildItem client/src -Recurse -File | ForEach-Object { $_.FullName.Replace((Get-Location).Path + '','') }
Completed with input: Get-ChildItem client/src -Recurse -File | ForEach-Object { $_.FullName.Replace((Get-Location).Path + '','') }

Ran terminal command: Get-ChildItem server/src -Recurse -File | ForEach-Object { $_.FullName.Replace((Get-Location).Path + '','') }

Ran terminal command: rg -n --glob '!**/node_modules/**' 'path=|Route\(|navigate\(|fetch\(|apiClient\.(get|post|put|patch|delete)|toast\.|Dialog|AlertDialog|onSubmit|onDelete|onEdit|search|filter|sort|export|download' client/src
Completed with input: rg -n --glob '!**/node_modules/**' 'path=|Route\(|navigate\(|fetch\(|apiClient\.(get|post|put|patch|delete)|toast\.|Dialog|AlertDialog|onSubmit|onDelete|onEdit|search|filter|sort|export|download' client/src

The inventory shows the product has 15 dashboard areas plus account flows, and the backend has matching domains for tasks, attendance, leave, teams, workspaces, analytics, email, and audit history. One useful discrepancy is already clear: the notification area is navigable but the header action says it is coming soon, so I’m validating those partial states before drafting the sales language.

Read , lines 1 to 260

Read , lines 1 to 260

Read , lines 1 to 300

Read 

Read , lines 1 to 320

Read , lines 1 to 260

Read , lines 1 to 320

Read , lines 1 to 280

Read , lines 1 to 320

Read , lines 1 to 300

Read , lines 1 to 320

Read , lines 1 to 300

Read 

Read , lines 1 to 280

The task and HR workflows are concrete: users can create, assign, filter, edit, delete, move, schedule, and inspect work items; HR can submit and approve leave, maintain leave types, review attendance, and view workforce calendars. I’m doing the final pass over administration, communication, settings, and audit controls, where sales claims often overreach unless the screen behavior is checked closely.

Read 

Read , lines 1 to 360

Read , lines 1 to 380

Read , lines 1 to 380

Read , lines 1 to 380

Read , lines 1 to 300

Read 

Read , lines 1 to 280

Ran terminal command: Get-ChildItem server/src/modules -Recurse -Filter *.routes.ts | ForEach-Object { Write-Output ("--- " + $_.FullName); Select-String -Path $_.FullName -Pattern 'router\.(get|post|put|patch|delete)' | ForEach-Object { $_.Line.Trim() } }

Ran terminal command: Get-ChildItem server/src/modules -Recurse -Filter *.service.ts | ForEach-Object { Write-Output ("--- " + $_.FullName); Select-String -Path $_.FullName -Pattern '^\s*(async )?[A-Za-z0-9_]+\(' | ForEach-Object { $_.Line.Trim() } }

Ran terminal command: Select-String -Path server/src/db/schema.ts -Pattern '^export const ' | ForEach-Object { $_.Line.Trim() }

Read , lines 1 to 360

Read 

Read , lines 1 to 360

Read 

Read , lines 1 to 380

Read , lines 1 to 320

Read , lines 1 to 360

Read 

Read , lines 1 to 300

Read , lines 1 to 420

Read , lines 1 to 420

Read , lines 110 to 330

Read , lines 250 to 390

The final reconciliation is nearly complete. The product’s strongest sales story is a single workspace for execution and people operations, while the honest caveats are limited to the placeholder notifications view, the attendance export control, and avatar editing; I’m checking the overview punch interaction once so those are not confused with fully delivered attendance features.

Read 

# Product Overview

Taskflow is a centralized workforce and work-management platform for organizations that need to coordinate employees, teams, tasks, attendance, leave, communication, and reporting in one place.

It is designed for:

- Employees managing their own work and leave
- Managers coordinating team tasks and approvals
- HR teams managing attendance, leave, teams, and workforce information
- Administrators managing users, workspaces, roles, and permissions

Taskflow helps replace disconnected spreadsheets, email threads, attendance records, and task lists with one organized workspace. It provides visibility into daily operations while ensuring users only access the areas relevant to their responsibilities.

# Key Product Features

## Module 1 — Account Access & Workspace Setup

### Feature 1 — Workspace Registration

**Status:** ✅ Fully Available

**What it does:**  
Allows a new organization or team administrator to create a workspace and register the first user account.

**How it helps:**  
Gives organizations a dedicated area where their employees, tasks, teams, HR records, and reports can be managed together.

**What users can do:**

- Create a workspace
- Enter the organization or workspace name
- Register the workspace owner
- Set a secure password
- Automatically use the user’s local time zone
- Receive an email verification message

### Feature 2 — Secure Sign-In

**Status:** ✅ Fully Available

**What it does:**  
Allows registered users to securely sign in and access the sections assigned to them.

**How it helps:**  
Protects business information and ensures employees, managers, HR users, and administrators see the appropriate workspace content.

**What users can do:**

- Sign in using email and password
- Receive clear messages for invalid credentials
- Receive guidance if their account is inactive
- Receive a reminder to verify their email
- Resend the verification email
- Sign out securely

### Feature 3 — Email Verification

**Status:** ✅ Fully Available

**What it does:**  
Confirms that a user’s email address is valid before account access is activated.

**How it helps:**  
Improves account security and ensures important workplace messages can reach the correct employee.

**What users can do:**

- Open the verification link sent by email
- Verify their account
- See whether an account is already verified
- Receive a message when a verification link has expired
- Request another verification email

### Feature 4 — Password Recovery

**Status:** ✅ Fully Available

**What it does:**  
Allows users to request a password reset and create a new password through a secure time-limited link.

**How it helps:**  
Reduces account access delays and avoids unnecessary support requests when users forget their passwords.

**What users can do:**

- Request a password reset using their email address
- Receive a reset link
- Create a new password
- Receive validation for password strength
- Confirm the new password
- Handle expired or invalid reset links

---

## Module 2 — Dashboard & Operational Overview

### Feature 1 — Business Overview Dashboard

**Status:** ✅ Fully Available

**What it does:**  
Provides a central view of current tasks, workforce size, priorities, task status, team workload, overdue work, and recent activity.

**How it helps:**  
Managers and administrators can understand the current state of operations without reviewing multiple sections individually.

**What users can do:**

- View total task counts
- See the highest current task priority
- View workforce totals
- Review task status distribution
- Review task priority distribution
- View workforce distribution by team
- See active tasks
- Review overdue tasks
- Monitor team workload
- View recent activity
- Access attendance punch controls

### Feature 2 — Workday Punch In and Punch Out

**Status:** ✅ Fully Available

**What it does:**  
Allows employees to record the start and end of their work session from the dashboard.

**How it helps:**  
Provides a simple way to track working time and gives employees visibility into their current workday session.

**What users can do:**

- Punch in
- Punch out
- View the current work session status
- See the time the session started
- View an active running work timer
- View accumulated working time
- Receive warnings when attendance rules prevent a punch action

### Feature 3 — Live Activity and Workload Monitoring

**Status:** ✅ Fully Available

**What it does:**  
Shows active work, overdue items, team workload, and recent workspace activity in the overview area.

**How it helps:**  
Makes bottlenecks, urgent work, and overloaded teams easier to identify.

**What users can do:**

- Review active tasks
- Identify overdue work
- Compare workload across teams
- Review recent workspace activity
- Use dashboard statistics as a starting point for deeper review

---

## Module 3 — Task Management

### Feature 1 — Task Creation and Assignment

**Status:** ✅ Fully Available

**What it does:**  
Allows authorized users to create work items with descriptions, priorities, statuses, teams, assignees, and due dates.

**How it helps:**  
Creates clear ownership and deadlines so employees know what needs to be completed and who is responsible.

**What users can do:**

- Create tasks
- Add a title and description
- Set a priority
- Set a task status
- Assign work to a team
- Assign one or more employees
- Set a due date
- Create tasks from the task list, board, or calendar
- Create tasks directly on a future calendar date

### Feature 2 — Task List Management

**Status:** ✅ Fully Available

**What it does:**  
Provides a structured list of tasks with status, priority, team, assignees, and due-date information.

**How it helps:**  
Gives employees and managers a practical way to review and maintain day-to-day work.

**What users can do:**

- View tasks available to them
- Search by task title or description
- Filter by team
- Filter by priority
- Filter by status
- Clear filters
- Change task status
- Open task details
- Edit tasks
- Delete permitted tasks
- View task creators and assignees

### Feature 3 — Role-Based Task Visibility

**Status:** ✅ Fully Available

**What it does:**  
Controls which tasks users can see based on their role and team responsibilities.

**How it helps:**  
Keeps workspaces focused and protects sensitive work while still giving managers the visibility they need.

**What users can do:**

- Administrators can view workspace tasks
- Team managers can view tasks belonging to their team
- Employees can view tasks they created or are assigned to
- Authorized users can edit or delete tasks according to their permissions

### Feature 4 — Task Discussions

**Status:** ✅ Fully Available

**What it does:**  
Allows users to view and add comments inside a task’s detail view.

**How it helps:**  
Keeps task-related questions, updates, and decisions attached to the work instead of scattered across separate conversations.

**What users can do:**

- Open task details
- View task status, priority, team, assignees, creator, and due date
- Read existing comments
- Add new comments
- Send comments directly from the task view

---

## Module 4 — Visual Workflow Board

### Feature 1 — Kanban Task Board

**Status:** ✅ Fully Available

**What it does:**  
Displays tasks visually in workflow columns such as To Do, In Progress, On Hold, Done, and Cancelled.

**How it helps:**  
Makes progress easy to understand at a glance and helps teams identify work that is waiting, active, or complete.

**What users can do:**

- View tasks grouped by team and status
- Search for tasks
- Filter by team
- Filter by priority
- Drag tasks between workflow stages
- Create tasks
- Edit tasks
- Open task details
- Add comments to tasks
- Clear active filters

### Feature 2 — Visual Status Updates

**Status:** ✅ Fully Available

**What it does:**  
Allows authorized users to move a task from one workflow stage to another.

**How it helps:**  
Keeps team progress current without requiring users to open multiple forms or records.

**What users can do:**

- Move a task to To Do
- Move a task to In Progress
- Move a task to On Hold
- Move a task to Done
- Move a task to Cancelled
- Receive confirmation when a task is moved

---

## Module 5 — Calendar & Scheduling

### Feature 1 — Work Calendar

**Status:** ✅ Fully Available

**What it does:**  
Displays tasks, leave events, and attendance information on a shared calendar.

**How it helps:**  
Helps employees and managers understand deadlines, absences, and availability in relation to planned work.

**What users can do:**

- View scheduled tasks
- View due dates
- View leave events where permitted
- View attendance information where permitted
- Move a task to a different due date
- Open task details
- Create a task from a calendar date
- Edit tasks from the calendar
- Prevent accidental task creation on past dates

### Feature 2 — HR Calendar

**Status:** ✅ Fully Available

**What it does:**  
Provides an HR-focused calendar showing attendance summaries, employee leave, and holidays.

**How it helps:**  
Gives HR and managers a date-based view of workforce availability and attendance patterns.

**What users can do:**

- View attendance events
- View leave events
- View holiday events
- Filter calendar information by category
- Open event details
- Review attendance totals and percentages
- Review employee, team, leave type, and reason information

---

## Module 6 — Attendance Management

### Feature 1 — Daily Attendance Sheet

**Status:** ✅ Fully Available

**What it does:**  
Provides HR and authorized managers with a daily attendance view for active employees.

**How it helps:**  
Replaces manual attendance tracking and provides a consistent record of presence, absence, lateness, and working time.

**What users can do:**

- Select a date
- View employee attendance records
- View employee teams and roles
- View check-in time
- View check-out time
- View total working hours
- Search employees by name
- Filter by department or team
- Refresh attendance information

### Feature 2 — Manual Attendance Updates

**Status:** ✅ Fully Available

**What it does:**  
Allows authorized users to record or correct attendance for individual employees.

**How it helps:**  
Allows HR to handle exceptions, corrections, late arrivals, half days, approved leave, and other attendance situations.

**What users can do:**

- Mark an employee as Present
- Mark an employee as Absent
- Mark an employee as Late
- Mark an employee as Half Day
- Mark an employee as On Leave
- Enter check-in and check-out times
- Confirm and save attendance changes

### Feature 3 — Attendance Statistics

**Status:** ✅ Fully Available

**What it does:**  
Summarizes attendance for a selected date and month.

**How it helps:**  
Helps HR and managers quickly identify attendance levels and workforce availability.

**What users can do:**

- View present employee totals
- View absent employee totals
- View late employee totals
- View half-day totals
- View employees on leave
- View unmarked attendance
- View attendance percentages
- View monthly average attendance
- Quickly select today or yesterday

### Feature 4 — Attendance Export

**Status:** ⚠️ Partially Available

**What it does:**  
The attendance area includes an export control, but the current action only displays a message rather than downloading a completed report.

**How it helps:**  
The interface indicates an intended reporting workflow, but the downloadable attendance report is not currently available to users.

**What users can do:**

- Select an attendance date
- Select the export option
- Receive a message that the report will be exported

---

## Module 7 — Leave Management

### Feature 1 — Employee Leave Requests

**Status:** ✅ Fully Available

**What it does:**  
Allows employees to review their leave balance and submit time-off requests.

**How it helps:**  
Creates a clear, trackable process for requesting leave and reduces informal or incomplete leave communication.

**What users can do:**

- View available leave types
- View total, used, and remaining leave days
- See exhausted leave types
- Select a leave type
- Select start and end dates
- Enter a reason
- See the calculated number of leave days
- Submit a request
- View pending requests
- View approved requests
- View rejected requests

### Feature 2 — Leave Validation and Balance Protection

**Status:** ✅ Fully Available

**What it does:**  
Checks leave requests before submission to prevent invalid dates, overlapping requests, and requests that exceed the available balance.

**How it helps:**  
Reduces scheduling conflicts and prevents inaccurate leave records.

**What users can do:**

- Receive date validation
- Receive warnings for overlapping requests
- Receive warnings when leave balance is exhausted
- Resubmit a previously rejected request
- See the remaining balance before applying

### Feature 3 — Leave Approval Management

**Status:** ✅ Fully Available

**What it does:**  
Allows HR and authorized managers to review and decide on employee leave requests.

**How it helps:**  
Provides a controlled approval process and makes leave decisions visible and traceable.

**What users can do:**

- View leave requests
- Search by employee or reason
- Filter by status
- Filter by leave type
- Filter by department
- View request details
- Approve requests
- Reject requests
- Review totals for pending, approved, rejected, and all requests

### Feature 4 — Leave Type Management

**Status:** ✅ Fully Available

**What it does:**  
Allows authorized HR and administrators to define the types of leave available to employees.

**How it helps:**  
Lets each organization configure leave rules according to its own policies.

**What users can do:**

- Create leave types
- Edit leave types
- Delete leave types
- Add descriptions
- Set leave colors
- Mark leave as paid or unpaid
- Set default available days
- Specify whether approval is required
- View active leave types

---

## Module 8 — HR Dashboard & Workforce Insights

### Feature 1 — HR Workforce Dashboard

**Status:** ✅ Fully Available

**What it does:**  
Provides HR-focused statistics, charts, employee lists, and workforce insights.

**How it helps:**  
Helps HR teams monitor employee-related activity and make decisions using current workforce information.

**What users can do:**

- View HR key performance indicators
- View HR charts
- View employee lists
- Filter by date range
- Filter by department
- Filter by employee
- Refresh the dashboard
- Export an HR report as a CSV file

### Feature 2 — Workforce Distribution and Trends

**Status:** ✅ Fully Available

**What it does:**  
Presents workforce information through charts and summaries covering employee distribution, attendance, leave, and related HR activity.

**How it helps:**  
Makes workforce patterns easier to identify and discuss with management.

**What users can do:**

- Review workforce charts
- Compare employee groups
- Review attendance-related information
- Review leave-related information
- Filter insights by date and employee group

---

## Module 9 — Analytics & Reporting

### Feature 1 — Operational Analytics

**Status:** ✅ Fully Available

**What it does:**  
Provides performance information about tasks, teams, workload, completion, attendance, employees, and leave.

**How it helps:**  
Allows managers and administrators to measure performance and identify areas that need attention.

**What users can do:**

- View key performance indicators
- Review task creation and completion
- Review overdue tasks
- Review completion time
- Review on-time completion
- View task status trends
- View priority trends
- View team performance
- View team workload
- View team completion rates
- View attendance trends
- View employee distribution
- View leave trends

### Feature 2 — Report Filtering

**Status:** ✅ Fully Available

**What it does:**  
Allows users to narrow reports to a specific period, employee, team, task status, or priority.

**How it helps:**  
Makes reports more useful for specific meetings, departments, reviews, or management decisions.

**What users can do:**

- Select a date range
- Filter by employee
- Filter by team
- Filter by task status
- Filter by task priority
- Refresh report information

### Feature 3 — PDF Analytics Report

**Status:** ✅ Fully Available

**What it does:**  
Generates a downloadable PDF report containing key metrics, charts, task details, team performance, workload, attendance, employee distribution, and leave trends.

**How it helps:**  
Gives managers and sales or leadership teams a presentation-ready report for reviews and planning.

**What users can do:**

- Apply report filters
- Generate a PDF report
- Download the report
- Review multiple business areas in one document

---

## Module 10 — Team Management

### Feature 1 — Team Creation and Maintenance

**Status:** ✅ Fully Available

**What it does:**  
Allows authorized HR users and administrators to create and maintain teams.

**How it helps:**  
Provides a clear organizational structure for assigning work, managing employees, and reviewing performance.

**What users can do:**

- Create teams
- Add team descriptions
- Edit team information
- Delete teams
- Search teams by name
- View team member counts

### Feature 2 — Team Member Management

**Status:** ✅ Fully Available

**What it does:**  
Allows authorized users to add or remove employees from teams.

**How it helps:**  
Keeps team assignments accurate and ensures task visibility and reporting reflect the current organization.

**What users can do:**

- View team members
- Search available employees
- Add employees to a team
- Remove employees from a team
- Review team membership

---

## Module 11 — Employee Management

### Feature 1 — Employee Directory

**Status:** ✅ Fully Available

**What it does:**  
Provides a centralized list of employees with their contact, role, team, employment, and account information.

**How it helps:**  
Makes employee information easier to find and maintain than separate records or spreadsheets.

**What users can do:**

- View employee profiles
- Search by name
- Search by email
- Filter by team
- View role and permissions
- View employment type
- View active or deactivated status
- View email verification status
- Open employee details

### Feature 2 — Employee Account Management

**Status:** ✅ Fully Available

**What it does:**  
Allows authorized administrators to create, update, deactivate, and remove employee accounts.

**How it helps:**  
Supports the employee lifecycle and keeps access aligned with current employment status.

**What users can do:**

- Add employees
- Edit employee information
- Assign roles
- Assign teams
- Set employment type
- Set account status
- Update phone information
- Delete employee accounts
- Review employee account details

### Feature 3 — Individual Permission Adjustments

**Status:** ✅ Fully Available

**What it does:**  
Allows administrators to grant or remove specific access rights for an individual employee in addition to their normal role.

**How it helps:**  
Provides flexibility when an employee needs special access without creating an entirely new role.

**What users can do:**

- View available permissions
- Add individual permissions
- Remove individual permissions
- Review the permissions assigned to an employee
- Keep role-based access and individual exceptions together

---

## Module 12 — Workspace Management

### Feature 1 — Multiple Workspaces

**Status:** ✅ Fully Available

**What it does:**  
Allows authorized users to maintain more than one workspace and switch between them.

**How it helps:**  
Supports organizations managing separate departments, companies, clients, or operational environments.

**What users can do:**

- View available workspaces
- Search workspaces
- Create a workspace
- Edit workspace information
- Delete a workspace
- Switch to another workspace
- See the currently active workspace
- Receive updated permissions after switching

### Feature 2 — Workspace Organization

**Status:** ✅ Fully Available

**What it does:**  
Shows workspace descriptions, member totals, task totals, ownership, creation details, and active status.

**How it helps:**  
Gives administrators a clear view of the organization’s workspace structure.

**What users can do:**

- View workspace descriptions
- View member counts
- View task counts
- Identify the current workspace
- Prevent deletion of the active workspace

---

## Module 13 — Roles & Access Control

### Feature 1 — Predefined User Roles

**Status:** ✅ Fully Available

**What it does:**  
Provides predefined access profiles for Administrators, HR users, Managers, and Employees.

**How it helps:**  
Makes it easier to provide the right level of access without configuring every employee individually.

**What users can do:**

- Use Administrator access
- Use HR access
- Use Manager access
- Use Employee access
- Automatically receive access appropriate to the assigned role

### Feature 2 — Custom Roles

**Status:** ✅ Fully Available

**What it does:**  
Allows administrators to create custom roles with selected access rights.

**How it helps:**  
Lets organizations match system access to their own structure and responsibilities.

**What users can do:**

- Create custom roles
- Add role descriptions
- Select permissions
- Edit custom roles
- Delete custom roles
- View role permission counts
- Distinguish system roles from custom roles

### Feature 3 — Permission-Based Navigation

**Status:** ✅ Fully Available

**What it does:**  
Shows users only the dashboard areas available to their assigned access rights.

**How it helps:**  
Reduces clutter for employees and improves control over sensitive HR and administrative information.

**What users can do:**

- Access permitted modules
- Receive an access-denied message when appropriate
- Return to the dashboard when a section is not available
- Manage access through roles and individual permissions

---

## Module 14 — Email Center

### Feature 1 — Individual and Bulk Email

**Status:** ✅ Fully Available

**What it does:**  
Allows authorized users to send workplace messages to one employee or multiple recipients.

**How it helps:**  
Centralizes HR and administrative communication and reduces the need to manage messages through separate tools.

**What users can do:**

- Select an individual recipient
- Select multiple recipients
- Send an email to a group
- Enter a subject
- Write a message
- Add attachments
- Drag and drop files into the message area
- Remove attachments before sending
- Receive confirmation after sending

### Feature 2 — Email Templates

**Status:** ✅ Fully Available

**What it does:**  
Provides reusable email templates for recurring HR and administrative messages.

**How it helps:**  
Saves time, improves consistency, and reduces the effort required to write common communications.

**What users can do:**

- Browse templates
- Use a template while composing an email
- Create templates
- Edit templates
- Delete custom templates
- Categorize templates as HR, Admin, or General
- Keep system templates protected

### Feature 3 — Email Activity Statistics

**Status:** ✅ Fully Available

**What it does:**  
Displays email volume and delivery information.

**How it helps:**  
Helps administrators understand communication activity and identify delivery issues.

**What users can do:**

- View total messages sent
- View messages sent this month
- View delivered messages
- View bounced messages
- View scheduled message counts

---

## Module 15 — Activity Tracking & Audit History

### Feature 1 — Workspace Activity Log

**Status:** ✅ Fully Available

**What it does:**  
Maintains a record of important workspace actions such as logins, task changes, user changes, attendance updates, and other administrative activity.

**How it helps:**  
Improves accountability and makes it easier to understand who performed an action and when.

**What users can do:**

- View recent workspace activity
- Search by user or action
- Filter by event type
- Filter by date range
- Review the user involved
- Review the action description
- Review the recorded time
- Review the source address
- View the total number of matching activities

### Feature 2 — Activity Export

**Status:** ✅ Fully Available

**What it does:**  
Allows authorized users to download filtered activity records as a CSV file.

**How it helps:**  
Supports audits, management reviews, compliance checks, and internal investigations.

**What users can do:**

- Apply activity filters
- Export the visible activity records
- Download the activity history as a CSV file

---

## Module 16 — Personal Settings

### Feature 1 — Profile Information

**Status:** ✅ Fully Available

**What it does:**  
Allows users to review their personal account information, role, email, phone number, and current workspace.

**How it helps:**  
Keeps employee information current and gives users a clear understanding of their account context.

**What users can do:**

- View their name
- View their email address
- View their role
- View their team
- View their phone number
- Update their phone number
- View their current workspace
- View their account status

### Feature 2 — Change Password

**Status:** ✅ Fully Available

**What it does:**  
Allows users to change their password after entering their current password.

**How it helps:**  
Gives employees control over account security without administrator involvement.

**What users can do:**

- Enter the current password
- Create a new password
- Confirm the new password
- Receive password validation
- Save the new password

### Feature 3 — Profile Image Update

**Status:** ⚠️ Partially Available

**What it does:**  
The profile area displays an avatar or initials and includes a change-avatar control, but uploading a new image is not currently available.

**How it helps:**  
The existing avatar display helps users identify employees, but profile image customization is limited in the current version.

**What users can do:**

- View their avatar or initials
- See role-based avatar styling
- Access the change-avatar control
- Cannot currently upload a replacement image

---

## Module 17 — Notifications

### Feature 1 — Notification Center

**Status:** ⚠️ Partially Available

**What it does:**  
A notifications section and notification icon are present in the product navigation, but the current notification page does not yet display a working notification list.

**How it helps:**  
The structure is prepared for centralized alerts, but users currently receive important confirmations and warnings through on-screen messages and email rather than a completed notification center.

**What users can do:**

- Access the notifications area
- See the notification icon in the dashboard header
- Receive on-screen success and error messages
- Receive selected workflow emails
- Cannot currently review a full notification history

# Backend/System Capability

The following capabilities are implemented as system functions but are not currently exposed as complete, normal user-facing features:

### Automated Attendance Synchronization

The system can automatically recalculate attendance totals and working time from recorded punch activity. It also includes a scheduled process for synchronizing missing attendance records.

### Bulk Attendance Processing

The system supports marking attendance for multiple employees at once, although the current visible attendance screen focuses on individual employee updates.

### Leave Request Removal

The system supports removing leave records, but the current employee leave screen does not provide a normal delete action.

### Automated Workflow Emails

The system can automatically send messages for events such as:

- Account verification
- Welcome messages
- Task assignments
- Leave request alerts to the relevant approver

### Session and Access Protection

The system protects workspace access through authenticated sessions, role permissions, account status checks, email verification, and workspace-specific access rules.

# Key Business Benefits

- **Centralized Operations** — Manage tasks, employees, teams, attendance, leave, communication, and reporting in one workspace.
- **Better Management Visibility** — Dashboards, charts, workload views, activity logs, and HR summaries show what is happening across the organization.
- **Faster Task Coordination** — Assign work, set due dates, discuss tasks, and move items through visual workflow stages.
- **Improved Accountability** — Task ownership, status history, comments, attendance records, and activity logs make responsibilities clearer.
- **Structured HR Administration** — Manage attendance, work sessions, leave balances, approvals, leave types, and workforce trends.
- **Flexible Access Control** — Use predefined or custom roles and individual permission adjustments to match organizational responsibilities.
- **Reduced Manual Work** — Reusable email templates, dashboard summaries, automated alerts, and downloadable reports simplify recurring operations.
- **Multi-Workspace Support** — Separate workspaces can be created and switched between for different business units or operational areas.
- **More Consistent Communication** — Individual and bulk email, attachments, templates, and recipient selection support organized internal communication.
- **Audit Readiness** — Searchable activity history and CSV export provide a record of important workspace actions.

# Feature Summary

| Module | Feature | What It Provides | Status |
|---|---|---|---|
| Account Access | Workspace Registration | Creates a dedicated organization workspace | ✅ Fully Available |
| Account Access | Sign-In and Verification | Secure account access and email confirmation | ✅ Fully Available |
| Account Access | Password Recovery | Time-limited password reset process | ✅ Fully Available |
| Dashboard | Operational Overview | Tasks, workforce, priorities, workload, and activity | ✅ Fully Available |
| Attendance | Workday Punching | Employee punch-in, punch-out, and live work timer | ✅ Fully Available |
| Task Management | Task Creation and Assignment | Shared work ownership, priorities, statuses, and deadlines | ✅ Fully Available |
| Task Management | Task List | Search, filters, editing, deletion, and status updates | ✅ Fully Available |
| Task Management | Task Discussions | Comments and updates attached to individual tasks | ✅ Fully Available |
| Kanban | Visual Workflow Board | Drag-and-drop task progress by team and status | ✅ Fully Available |
| Calendar | Work Calendar | Tasks, leave, attendance, and due-date scheduling | ✅ Fully Available |
| HR | Attendance Management | Daily attendance, manual corrections, and statistics | ✅ Fully Available |
| HR | Attendance Export | Export control exists but does not yet download a report | ⚠️ Partially Available |
| Leave | Employee Leave Requests | Leave balances, applications, and request tracking | ✅ Fully Available |
| Leave | Leave Approvals | Search, filtering, approval, rejection, and details | ✅ Fully Available |
| Leave | Leave Types | Configurable paid/unpaid leave rules and balances | ✅ Fully Available |
| HR Dashboard | Workforce Insights | HR metrics, charts, employee lists, and CSV export | ✅ Fully Available |
| Analytics | Performance Reporting | KPIs, task trends, team workload, attendance, and leave trends | ✅ Fully Available |
| Analytics | PDF Reports | Downloadable filtered operational reports | ✅ Fully Available |
| Teams | Team Management | Create, edit, search, delete, and organize teams | ✅ Fully Available |
| Employees | Employee Directory | Centralized employee records and status management | ✅ Fully Available |
| Workspaces | Workspace Management | Create, edit, search, delete, and switch workspaces | ✅ Fully Available |
| Access Control | Roles and Permissions | Predefined roles, custom roles, and individual access | ✅ Fully Available |
| Email Center | Individual and Bulk Email | Workplace communication with attachments | ✅ Fully Available |
| Email Center | Email Templates | Reusable HR and administrative messages | ✅ Fully Available |
| Activity | Audit History | Searchable workspace activity and CSV export | ✅ Fully Available |
| Settings | Profile and Password | Personal details, phone update, and password change | ✅ Fully Available |
| Settings | Avatar Upload | Avatar display exists, but image upload is unavailable | ⚠️ Partially Available |
| Notifications | Notification Center | Navigation exists, but the notification list is not complete | ⚠️ Partially Available |