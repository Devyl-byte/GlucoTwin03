import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles.css";
import './site/theme.css';
import './site/polish.css';
import './site/caseLayout.css';
import './site/cobalt.css';

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode><App /></React.StrictMode>,
);
