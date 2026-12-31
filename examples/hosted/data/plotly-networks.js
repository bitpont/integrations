// Load Plotly.js and provide a div with id="myDiv" before this file.
var container = document.getElementById('myDiv');
var button = document.createElement('button');
button.textContent = 'Load network data';
container.appendChild(button);
button.onclick = async function() {
  button.disabled = true;
  try {
    var response = await fetch('https://www.bitpont.com/api/v1/agent/networks');
    if (!response.ok) throw new Error('HTTP ' + response.status);
    var payload = await response.json();
    var rows = payload.data.networks
      .filter(row => row.name && Number.isFinite(row.tokens))
      .sort((a, b) => b.tokens - a.tokens)
      .slice(0, 8);
    if (!rows.length) throw new Error('No network data');
    button.remove();
    await Plotly.newPlot(container, [{
      type: 'bar',
      x: rows.map(row => row.name),
      y: rows.map(row => row.tokens)
    }], {
      title: {text: 'Listed tokens by network'},
      xaxis: {automargin: true},
      yaxis: {rangemode: 'tozero'}
    });
  } catch (error) {
    container.textContent = 'Could not load the chart: ' + error.message;
  }
};
