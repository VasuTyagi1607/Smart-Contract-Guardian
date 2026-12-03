import Dashboard from './Dashboard';

// One page. Dashboard auto-detects: pick 1 file -> full single-file audit;
// pick several / a folder -> it hands off to the multi-file pipeline.
function App() {
  return <Dashboard />;
}

export default App;
