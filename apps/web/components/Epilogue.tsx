/** How to run it on your own machine and connect Kiro. */
export function Epilogue() {
  return (
    <footer className="epilogue">
      <div className="epilogue__text">
        <h2>Run it on your own machine.</h2>
        <p>The same engine runs from the command line and through an MCP server, so Kiro can run the terms, read a failure and write the bugfix spec itself. Nothing runs that a person hasn’t approved.</p>
        <pre className="commands">
{`npm install
npm run build
npm run reaper -- analyse
npm run reaper -- approve --all-recommended
npm run reaper -- run`}
        </pre>
        <p>
          The setup for Kiro is in <code>packages/mcp/README.md</code>. ContractReaper is MIT licensed and was built for Kiroween 2026.
        </p>
      </div>
    </footer>
  );
}
