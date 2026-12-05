import React from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    if (import.meta.env.DEV)
      console.error("NewRa UI Error Caught:", error, errorInfo);
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <main className="atlas-app">
          <section className="atlas-loading" role="alert">
            <AlertTriangle size={28} aria-hidden="true" />
            <h1>Atlas couldn’t open this view</h1>
            <p>
              Reload the workspace to try again. Any unsaved edits in this view
              may be lost.
            </p>
            <button className="primary" onClick={this.handleReset}>
              <RefreshCw size={16} aria-hidden="true" /> Reload workspace
            </button>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}
