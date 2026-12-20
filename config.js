// Settings for the SAJUSBC grading site.
window.GRADING_CONFIG = {
  // Web app address of the Apps Script attached to the private grading Gsheet
  // (Extensions > Apps Script > Deploy > Web app). Leave empty for test mode:
  // grades are then kept only in this browser.
  scriptUrl: "https://script.google.com/macros/s/AKfycbx77xHu5H8PEjCPDURJHiNMr9YebiK-pbyeQ2EkrDLKMuK2tQl-ScxkDoFLoAogRMxt/exec",

  // Sessions the site can show. Each file comes from tools/lin2json.py and
  // uses code names only.
  sessions: {
    "u26w-2024-f4": { file: "data/u26w-2024-f4.json", category: "U26W" },
  },

  // Rubric for each category (opens in a new tab).
  rubrics: {
    U16: "https://docs.google.com/document/d/1kpPK6qJPXo4yilFBhfe0Yg1UA4zLDMrVCnHvshC6iL4/edit",
    U26W: "https://docs.google.com/document/d/16-VerWOkb46-zpfWvl9g9s-GigRK0XX26HkJ3v5oTuo/edit",
  },

  // Show a link to BBO's hand viewer. Off: that viewer has a double-dummy (DD) button.
  showBboLink: false,
  // Grader rows with this Code are practice links: grades stay in the browser
  practiceCode: "SAMPLE",

  // Practice link: works without the Gsheet, and grades stay in the browser. It grades
  // every seat at every table of the test session.
  demo: {
    token: "demo-7fq2x9mw",
    grader: { code: "TEST", name: "Test grader" },
    items: "all",
    session: "u26w-2024-f4",
  },
};
